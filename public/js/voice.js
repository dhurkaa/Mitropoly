/**
 * Proximity voice chat: full-mesh WebRTC audio (≤8 players) with each remote
 * stream routed through a PannerNode positioned at that player's head.
 *
 * Glare avoidance: the player with the lexicographically smaller id sends the offer.
 */
const SPEAK_THRESHOLD = 0.035;

export class Voice {
  constructor({ socket, world, myId, onState }) {
    this.socket = socket;
    this.world = world;
    this.myId = myId;
    this.onState = onState || (() => {});
    this.enabled = false;
    this.muted = false;
    this.stream = null;
    this.ctx = null;
    this.peers = new Map(); // id -> { pc, panner, analyser, audioEl, pendingIce, speaking }
    this.iceServers = [{ urls: 'stun:stun.l.google.com:19302' }];
    this.roomPlayers = [];
    this.localSpeaking = false;

    socket.on('rtc', ({ from, data }) => this.onSignal(from, data).catch((e) => console.warn('rtc', e)));
    this.meter = setInterval(() => this.measure(), 120);
  }

  async enable() {
    if (this.enabled) return;
    try {
      const cfg = await fetch('/api/config').then((r) => r.json());
      if (Array.isArray(cfg.iceServers)) this.iceServers = cfg.iceServers;
    } catch { /* defaults */ }

    this.ctx = new (window.AudioContext || window.webkitAudioContext)();
    await this.ctx.resume();
    let micError = null;
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
      const src = this.ctx.createMediaStreamSource(this.stream);
      this.localAnalyser = this.ctx.createAnalyser();
      this.localAnalyser.fftSize = 512;
      src.connect(this.localAnalyser);
    } catch (err) {
      micError = err;
      this.stream = null; // listen-only
    }
    this.enabled = true;
    this.socket.emit('voice', true);
    this.reconcile(this.roomPlayers);
    this.emitState();
    return { listenOnly: !this.stream, micError };
  }

  disable() {
    if (!this.enabled) return;
    this.enabled = false;
    [...this.peers.keys()].forEach((id) => this.closePeer(id));
    if (this.stream) this.stream.getTracks().forEach((t) => t.stop());
    this.stream = null;
    if (this.ctx) this.ctx.close();
    this.ctx = null;
    this.socket.emit('voice', false);
    this.emitState();
  }

  toggleMute() {
    if (!this.stream) return this.muted;
    this.muted = !this.muted;
    this.stream.getAudioTracks().forEach((t) => { t.enabled = !this.muted; });
    this.emitState();
    return this.muted;
  }

  emitState() {
    this.onState({ enabled: this.enabled, muted: this.muted, listenOnly: this.enabled && !this.stream, speaking: this.localSpeaking });
  }

  /** Keep peer connections in line with who is in voice. */
  reconcile(players) {
    this.roomPlayers = players || [];
    if (!this.enabled) return;
    const want = new Set(this.roomPlayers.filter((p) => p.id !== this.myId && p.voice && p.connected).map((p) => p.id));
    [...this.peers.keys()].forEach((id) => { if (!want.has(id)) this.closePeer(id); });
    want.forEach((id) => {
      if (!this.peers.has(id) && this.myId < id) this.call(id);
    });
  }

  createPeer(id) {
    const pc = new RTCPeerConnection({ iceServers: this.iceServers });
    const peer = { pc, pendingIce: [], panner: null, analyser: null, audioEl: null, speaking: false };
    this.peers.set(id, peer);

    if (this.stream) this.stream.getAudioTracks().forEach((t) => pc.addTrack(t, this.stream));

    pc.onicecandidate = (e) => {
      if (e.candidate) this.socket.emit('rtc', { to: id, data: { type: 'ice', candidate: e.candidate } });
    };
    pc.ontrack = (e) => this.attachAudio(id, e.streams[0] || new MediaStream([e.track]));
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'failed') {
        this.closePeer(id);
        setTimeout(() => this.reconcile(this.roomPlayers), 2000);
      }
    };
    return peer;
  }

  async call(id) {
    const peer = this.createPeer(id);
    if (!this.stream) peer.pc.addTransceiver('audio', { direction: 'recvonly' });
    const offer = await peer.pc.createOffer();
    await peer.pc.setLocalDescription(offer);
    this.socket.emit('rtc', { to: id, data: { type: 'offer', sdp: peer.pc.localDescription } });
  }

  async onSignal(from, data) {
    if (!this.enabled || !data) return;
    let peer = this.peers.get(from);
    if (data.type === 'offer') {
      if (peer) this.closePeer(from);
      peer = this.createPeer(from);
      await peer.pc.setRemoteDescription(data.sdp);
      await this.flushIce(peer);
      const answer = await peer.pc.createAnswer();
      await peer.pc.setLocalDescription(answer);
      this.socket.emit('rtc', { to: from, data: { type: 'answer', sdp: peer.pc.localDescription } });
    } else if (data.type === 'answer' && peer) {
      await peer.pc.setRemoteDescription(data.sdp);
      await this.flushIce(peer);
    } else if (data.type === 'ice' && peer) {
      if (peer.pc.remoteDescription) await peer.pc.addIceCandidate(data.candidate).catch(() => {});
      else peer.pendingIce.push(data.candidate);
    }
  }

  async flushIce(peer) {
    const list = peer.pendingIce.splice(0);
    for (const c of list) await peer.pc.addIceCandidate(c).catch(() => {});
  }

  attachAudio(id, stream) {
    const peer = this.peers.get(id);
    if (!peer || !this.ctx || peer.panner) return;
    // Chrome only feeds remote WebRTC audio into WebAudio if it's also attached to a (muted) element.
    const el = new Audio();
    el.srcObject = stream;
    el.muted = true;
    el.play().catch(() => {});
    peer.audioEl = el;

    const src = this.ctx.createMediaStreamSource(stream);
    const panner = this.ctx.createPanner();
    panner.panningModel = 'HRTF';
    panner.distanceModel = 'linear';
    panner.refDistance = 1.2;
    panner.maxDistance = 16;
    panner.rolloffFactor = 1;
    const analyser = this.ctx.createAnalyser();
    analyser.fftSize = 512;
    src.connect(analyser);
    src.connect(panner).connect(this.ctx.destination);
    peer.panner = panner;
    peer.analyser = analyser;
    peer.source = src;
  }

  closePeer(id) {
    const peer = this.peers.get(id);
    if (!peer) return;
    try { peer.pc.close(); } catch { /* ignore */ }
    if (peer.source) peer.source.disconnect();
    if (peer.panner) peer.panner.disconnect();
    if (peer.audioEl) peer.audioEl.srcObject = null;
    this.world.setSpeaking(id, false);
    this.peers.delete(id);
  }

  /** Every frame: move the listener to the camera and each voice to its avatar's head. */
  update() {
    if (!this.ctx || !this.enabled) return;
    const L = this.ctx.listener;
    const { pos, fwd, up } = this.world.listenerPose();
    const t = this.ctx.currentTime;
    if (L.positionX) {
      L.positionX.setTargetAtTime(pos.x, t, 0.05);
      L.positionY.setTargetAtTime(pos.y, t, 0.05);
      L.positionZ.setTargetAtTime(pos.z, t, 0.05);
      L.forwardX.setTargetAtTime(fwd.x, t, 0.05);
      L.forwardY.setTargetAtTime(fwd.y, t, 0.05);
      L.forwardZ.setTargetAtTime(fwd.z, t, 0.05);
      L.upX.setTargetAtTime(up.x, t, 0.05);
      L.upY.setTargetAtTime(up.y, t, 0.05);
      L.upZ.setTargetAtTime(up.z, t, 0.05);
    } else {
      L.setPosition(pos.x, pos.y, pos.z);
      L.setOrientation(fwd.x, fwd.y, fwd.z, up.x, up.y, up.z);
    }
    this.peers.forEach((peer, id) => {
      if (!peer.panner) return;
      const head = this.world.getHeadPosition(id);
      if (!head) return;
      if (peer.panner.positionX) {
        peer.panner.positionX.setTargetAtTime(head.x, t, 0.05);
        peer.panner.positionY.setTargetAtTime(head.y, t, 0.05);
        peer.panner.positionZ.setTargetAtTime(head.z, t, 0.05);
      } else peer.panner.setPosition(head.x, head.y, head.z);
    });
  }

  measure() {
    const level = (an) => {
      if (!an) return 0;
      const buf = new Float32Array(an.fftSize);
      an.getFloatTimeDomainData(buf);
      let sum = 0;
      for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
      return Math.sqrt(sum / buf.length);
    };
    const now = performance.now();
    this.peers.forEach((peer, id) => {
      if (level(peer.analyser) > SPEAK_THRESHOLD) peer.lastLoud = now;
      const on = now - (peer.lastLoud || 0) < 450; // hold so the indicator doesn't flicker between words
      if (on !== peer.speaking) { peer.speaking = on; this.world.setSpeaking(id, on); }
    });
    if (this.enabled && !this.muted && level(this.localAnalyser) > SPEAK_THRESHOLD) this.localLoud = now;
    const me = this.enabled && !this.muted && now - (this.localLoud || 0) < 450;
    if (me !== this.localSpeaking) { this.localSpeaking = me; this.emitState(); }
  }

  speakingIds() {
    return new Set([...this.peers.entries()].filter(([, p]) => p.speaking).map(([id]) => id));
  }
}
