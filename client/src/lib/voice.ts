// WebRTC voice: a full mesh of peer connections (fine for small groups), with
// Socket.io relaying offers/answers/ICE. Uses the "perfect negotiation"
// pattern so either side can (re)negotiate, e.g. when screen sharing starts.
import { useStore } from '../store/store';
import { playPing } from './notify';
import { emitAck, getSocket } from './socket';

interface Peer {
  pc: RTCPeerConnection;
  polite: boolean;
  makingOffer: boolean;
  ignoreOffer: boolean;
  audio: HTMLAudioElement;
  screenSenders: RTCRtpSender[];
}

interface JoinResponse {
  ok: boolean;
  error?: string;
  channelId: string;
  peers: string[];
  iceServers: RTCIceServer[];
  bitrateKbps: number;
  canSpeak: boolean;
}

class VoiceManager {
  private peers = new Map<string, Peer>();
  private local: MediaStream | null = null;
  private screen: MediaStream | null = null;
  private iceServers: RTCIceServer[] = [];
  private bitrateKbps = 64;
  private screenBitrateKbps = 2500;
  private analyser: { ctx: AudioContext; node: AnalyserNode; timer: number } | null = null;
  private speaking = false;
  private bound = false;

  private get me() {
    return useStore.getState().me!.id;
  }

  private bindSocket() {
    const socket = getSocket();
    if (!socket || this.bound) return;
    this.bound = true;
    socket.on('voice:peer-joined', ({ userId }: { userId: string }) => {
      this.createPeer(userId);
      playPing('join');
    });
    socket.on('voice:peer-left', ({ userId }: { userId: string }) => {
      this.closePeer(userId);
      playPing('leave');
    });
    socket.on('voice:signal', ({ from, data }: { from: string; data: { description?: RTCSessionDescriptionInit; candidate?: RTCIceCandidateInit } }) => {
      void this.onSignal(from, data);
    });
    socket.on('voice:kicked', () => {
      this.cleanup();
      useStore.setState({ voice: null });
    });
    socket.on('disconnect', () => {
      if (useStore.getState().voice) {
        this.cleanup();
        useStore.setState({ voice: null });
      }
    });
  }

  /** Call after (re)connecting the socket so handlers attach to the new socket. */
  resetSocketBinding() {
    this.bound = false;
  }

  async join(serverId: string, channelId: string) {
    const state = useStore.getState();
    if (state.voice?.channelId === channelId) return;
    if (state.voice) await this.leave();
    this.bindSocket();
    useStore.setState({ voice: { serverId, channelId, connecting: true, streaming: false } });

    try {
      this.local = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }, video: false });
    } catch {
      this.local = null;
      useStore.getState().toast('Microphone unavailable — joined in listen-only mode', 'info');
      useStore.setState({ selfMuted: true });
    }

    const { selfMuted, selfDeafened } = useStore.getState();
    let res: JoinResponse;
    try {
      res = await emitAck<JoinResponse>('voice:join', { channelId, muted: selfMuted || !this.local, deafened: selfDeafened });
    } catch (err) {
      this.cleanup();
      useStore.setState({ voice: null });
      throw err;
    }
    if (!res.ok) {
      this.cleanup();
      useStore.setState({ voice: null });
      throw new Error(res.error ?? 'Could not join voice');
    }
    this.iceServers = res.iceServers;
    this.bitrateKbps = res.bitrateKbps;
    if (!res.canSpeak) useStore.setState({ selfMuted: true });
    this.applyMute();
    this.startSpeakingDetection();
    for (const peerId of res.peers) this.createPeer(peerId);
    useStore.setState({ voice: { serverId, channelId, connecting: false, streaming: false } });
    playPing('join');
  }

  async leave() {
    getSocket()?.emit('voice:leave', {});
    this.cleanup();
    useStore.setState({ voice: null });
    playPing('leave');
  }

  private cleanup() {
    for (const id of [...this.peers.keys()]) this.closePeer(id);
    this.local?.getTracks().forEach((t) => t.stop());
    this.local = null;
    this.screen?.getTracks().forEach((t) => t.stop());
    this.screen = null;
    if (this.analyser) {
      clearInterval(this.analyser.timer);
      void this.analyser.ctx.close();
      this.analyser = null;
    }
    this.speaking = false;
    useStore.setState({ remoteStreams: {}, localScreen: null, localSpeaking: false });
  }

  private createPeer(userId: string) {
    if (this.peers.has(userId)) return this.peers.get(userId)!;
    const pc = new RTCPeerConnection({ iceServers: this.iceServers });
    const audio = new Audio();
    audio.autoplay = true;
    const peer: Peer = { pc, polite: this.me > userId, makingOffer: false, ignoreOffer: false, audio, screenSenders: [] };
    this.peers.set(userId, peer);

    const signal = (data: unknown) => getSocket()?.emit('voice:signal', { to: userId, data });

    pc.onicecandidate = ({ candidate }) => candidate && signal({ candidate: candidate.toJSON() });
    pc.onnegotiationneeded = async () => {
      try {
        peer.makingOffer = true;
        await pc.setLocalDescription();
        signal({ description: pc.localDescription });
      } catch (err) {
        console.warn('negotiation failed', err);
      } finally {
        peer.makingOffer = false;
      }
    };
    pc.ontrack = ({ track, streams }) => {
      if (track.kind === 'audio') {
        audio.srcObject = streams[0] ?? new MediaStream([track]);
        audio.muted = useStore.getState().selfDeafened;
        void audio.play().catch(() => {});
      } else if (track.kind === 'video') {
        const stream = streams[0] ?? new MediaStream([track]);
        useStore.setState({ remoteStreams: { ...useStore.getState().remoteStreams, [userId]: stream } });
        const clear = () => {
          const next = { ...useStore.getState().remoteStreams };
          if (next[userId] === stream) {
            delete next[userId];
            useStore.setState({ remoteStreams: next });
          }
        };
        track.onended = clear;
        stream.onremovetrack = clear;
      }
    };
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'connected') this.applyBitrates(peer);
      if (pc.connectionState === 'failed') pc.restartIce();
    };

    if (this.local) for (const track of this.local.getAudioTracks()) pc.addTrack(track, this.local);
    if (this.screen) for (const track of this.screen.getTracks()) peer.screenSenders.push(pc.addTrack(track, this.screen));
    return peer;
  }

  private closePeer(userId: string) {
    const peer = this.peers.get(userId);
    if (!peer) return;
    peer.pc.close();
    peer.audio.srcObject = null;
    this.peers.delete(userId);
    const streams = { ...useStore.getState().remoteStreams };
    delete streams[userId];
    useStore.setState({ remoteStreams: streams });
  }

  private async onSignal(from: string, data: { description?: RTCSessionDescriptionInit; candidate?: RTCIceCandidateInit }) {
    const peer = this.peers.get(from) ?? this.createPeer(from);
    const { pc } = peer;
    try {
      if (data.description) {
        const collision = data.description.type === 'offer' && (peer.makingOffer || pc.signalingState !== 'stable');
        peer.ignoreOffer = !peer.polite && collision;
        if (peer.ignoreOffer) return;
        await pc.setRemoteDescription(data.description);
        if (data.description.type === 'offer') {
          await pc.setLocalDescription();
          getSocket()?.emit('voice:signal', { to: from, data: { description: pc.localDescription } });
        }
      } else if (data.candidate) {
        try {
          await pc.addIceCandidate(data.candidate);
        } catch (err) {
          if (!peer.ignoreOffer) throw err;
        }
      }
    } catch (err) {
      console.warn('signal handling failed', err);
    }
  }

  private applyBitrates(peer: Peer) {
    for (const sender of peer.pc.getSenders()) {
      if (!sender.track) continue;
      const params = sender.getParameters();
      if (!params.encodings?.length) params.encodings = [{}];
      params.encodings[0].maxBitrate = (sender.track.kind === 'audio' ? this.bitrateKbps : this.screenBitrateKbps) * 1000;
      sender.setParameters(params).catch(() => {});
    }
  }

  applyMute() {
    const { selfMuted, selfDeafened } = useStore.getState();
    this.local?.getAudioTracks().forEach((t) => (t.enabled = !selfMuted && !selfDeafened));
    for (const p of this.peers.values()) p.audio.muted = selfDeafened;
    getSocket()?.emit('voice:update', { muted: selfMuted || selfDeafened, deafened: selfDeafened });
  }

  private startSpeakingDetection() {
    if (!this.local) return;
    try {
      const ctx = new AudioContext();
      const node = ctx.createAnalyser();
      node.fftSize = 512;
      ctx.createMediaStreamSource(this.local).connect(node);
      const data = new Uint8Array(node.frequencyBinCount);
      let quietFor = 0;
      const timer = window.setInterval(() => {
        node.getByteFrequencyData(data);
        const avg = data.reduce((a, b) => a + b, 0) / data.length;
        const { selfMuted, selfDeafened } = useStore.getState();
        const loud = avg > 14 && !selfMuted && !selfDeafened;
        quietFor = loud ? 0 : quietFor + 1;
        const next = loud || (this.speaking && quietFor < 4);
        if (next !== this.speaking) {
          this.speaking = next;
          useStore.setState({ localSpeaking: next });
          getSocket()?.emit('voice:speaking', { speaking: next });
        }
      }, 100);
      this.analyser = { ctx, node, timer };
    } catch {
      /* no audio context */
    }
  }

  async startScreenShare() {
    const res = await emitAck<{ ok: boolean; error?: string; hd: boolean; maxHeight: number; maxFps: number; maxBitrateKbps: number }>('voice:stream', { streaming: true });
    if (!res.ok) throw new Error(res.error ?? 'Could not start screen share');
    try {
      this.screen = await navigator.mediaDevices.getDisplayMedia({
        video: { height: { ideal: res.maxHeight, max: res.maxHeight }, frameRate: { ideal: res.maxFps, max: res.maxFps } },
        audio: true,
      });
    } catch {
      getSocket()?.emit('voice:stream', { streaming: false }, () => {});
      return null;
    }
    this.screenBitrateKbps = res.maxBitrateKbps;
    const videoTrack = this.screen.getVideoTracks()[0];
    videoTrack.contentHint = 'detail';
    videoTrack.onended = () => void this.stopScreenShare();
    for (const peer of this.peers.values()) {
      for (const track of this.screen.getTracks()) peer.screenSenders.push(peer.pc.addTrack(track, this.screen));
      this.applyBitrates(peer);
    }
    useStore.setState({ localScreen: this.screen, voice: { ...useStore.getState().voice!, streaming: true } });
    return res;
  }

  async stopScreenShare() {
    if (!this.screen) return;
    this.screen.getTracks().forEach((t) => t.stop());
    for (const peer of this.peers.values()) {
      for (const sender of peer.screenSenders) {
        try {
          peer.pc.removeTrack(sender);
        } catch {
          /* already closed */
        }
      }
      peer.screenSenders = [];
    }
    this.screen = null;
    getSocket()?.emit('voice:stream', { streaming: false }, () => {});
    const voice = useStore.getState().voice;
    useStore.setState({ localScreen: null, voice: voice ? { ...voice, streaming: false } : null });
  }
}

export const voice = new VoiceManager();

export function toggleMute() {
  const s = useStore.getState();
  const muted = !s.selfMuted;
  useStore.setState({ selfMuted: muted, selfDeafened: muted ? s.selfDeafened : false });
  voice.applyMute();
}

export function toggleDeafen() {
  const s = useStore.getState();
  const deafened = !s.selfDeafened;
  useStore.setState({ selfDeafened: deafened, selfMuted: deafened ? true : s.selfMuted && !s.selfDeafened ? s.selfMuted : false });
  voice.applyMute();
}
