import * as audio from './audio.js';
import { prefs, onCellular } from './device.js';
import { isBlocked } from './safety.js';

/**
 * Proximity voice chat: full-mesh WebRTC audio (up to 16 players) with each remote
 * stream routed through a PannerNode positioned at that player's head, on the shared
 * audio system's 'voice' channel (the listener is moved by audio.update each frame).
 *
 * Glare avoidance: the player with the lexicographically smaller id sends the offer.
 */
const SPEAK_THRESHOLD = 0.035;
const HRTF_NEAR = 6;   // metres: closer voices get full 3D (HRTF), the rest cheap stereo panning
const HRTF_FAR = 8;
const RESTART_AFTER_MS = 3000; // a "disconnected" call gets an ICE restart after this long

/** Speech-friendly Opus: mono, 32 kbps, in-band error correction (covers lost packets). */
function tuneOpus(sdp) {
  const m = /a=rtpmap:(\d+) opus\/48000[^\r\n]*/i.exec(sdp);
  if (!m) return sdp;
  const pt = m[1];
  const want = { useinbandfec: '1', stereo: '0', maxaveragebitrate: onCellular() ? '16000' : '32000' };
  const re = new RegExp(`a=fmtp:${pt} ([^\r\n]*)`);
  if (re.test(sdp)) {
    return sdp.replace(re, (_, params) => {
      const kv = Object.fromEntries(params.split(';').filter(Boolean).map((x) => x.trim().split('=')));
      Object.assign(kv, want);
      return `a=fmtp:${pt} ${Object.entries(kv).map(([k, v]) => `${k}=${v}`).join(';')}`;
    });
  }
  return sdp.replace(m[0], `${m[0]}\r\na=fmtp:${pt} ${Object.entries(want).map(([k, v]) => `${k}=${v}`).join(';')}`);
}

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
    this.mutes = new Set(); // players I don't want to hear (until I leave)

    socket.on('rtc', ({ from, data }) => this.onSignal(from, data).catch((e) => console.warn('rtc', e)));
    this.meter = setInterval(() => this.measure(), 120);
  }

  async enable() {
    if (this.enabled) return;
    try {
      const cfg = await fetch('/api/config').then((r) => r.json());
      if (Array.isArray(cfg.iceServers)) this.iceServers = cfg.iceServers;
    } catch { /* defaults */ }

    this.ctx = audio.context();
    await this.ctx.resume();
    let micError = null;
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 },
      });
      const src = this.ctx.createMediaStreamSource(this.stream);
      this.localAnalyser = this.ctx.createAnalyser();
      this.localAnalyser.fftSize = 512;
      src.connect(this.localAnalyser);
      this.localSource = src;
    } catch (err) {
      micError = err;
      this.stream = null; // listen-only
    }
    this.enabled = true;
    if (prefs.ptt && this.stream) this.toggleMute(true);
    this.announce();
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
    if (this.localSource) { this.localSource.disconnect(); this.localSource = null; }
    this.localAnalyser = null; // the shared context stays open for sound effects
    this.ctx = null;
    this.socket.emit('voice', false);
    this.emitState();
  }

  /** Tell the lobby I'm in voice (and whether only with my own table). */
  announce() { this.socket.emit('voice', this.enabled ? { on: true, tableOnly: Boolean(prefs.voiceTable) } : false); }

  toggleMute(force) {
    if (!this.stream) return this.muted;
    this.muted = typeof force === 'boolean' ? force : !this.muted;
    this.stream.getAudioTracks().forEach((t) => { t.enabled = !this.muted; });
    this.emitState();
    return this.muted;
  }

  /** Not hearing one player any more, on this device only. */
  mutePlayer(id, on) {
    if (on) this.mutes.add(id); else this.mutes.delete(id);
    const peer = this.peers.get(id);
    if (peer && peer.gain) peer.gain.gain.value = on ? 0 : 1;
  }

  emitState() {
    this.onState({ enabled: this.enabled, muted: this.muted, listenOnly: this.enabled && !this.stream, speaking: this.localSpeaking });
  }

  /**
   * Who may hear me (Werewolf: nobody at night except the pack; ghosts only other ghosts).
   * hear(id) → boolean, or null for everybody. My voice simply isn't sent to the others.
   */
  setRule(hear) {
    this.rule = hear;
    this.peers.forEach((peer, id) => this.applyRule(peer, id));
  }
  applyRule(peer, id) {
    const on = !this.rule || this.rule(id);
    if (!peer.sender || peer.sending === on) return;
    peer.sending = on;
    peer.sender.replaceTrack(on ? peer.track : null).catch(() => { peer.sending = undefined; });
  }

  /** Keep peer connections in line with who is in voice. */
  reconcile(players) {
    this.roomPlayers = players || [];
    if (!this.enabled) return;
    // "My table only" works both ways: both sides work out the same answer, so nobody waits for a
    // call that never comes. People who are walking around count as one group.
    const me = this.roomPlayers.find((p) => p.id === this.myId) || {};
    const together = (p) => !(p.voiceTable || prefs.voiceTable) || (p.table || null) === (me.table || null);
    const want = new Set(this.roomPlayers.filter((p) => p.id !== this.myId && p.voice && p.connected && !isBlocked(p.id) && together(p)).map((p) => p.id));
    [...this.peers.keys()].forEach((id) => { if (!want.has(id)) this.closePeer(id); });
    want.forEach((id) => {
      if (!this.peers.has(id) && this.myId < id) this.call(id);
    });
  }

  createPeer(id) {
    const pc = new RTCPeerConnection({ iceServers: this.iceServers });
    const peer = { pc, pendingIce: [], panner: null, analyser: null, audioEl: null, speaking: false };
    this.peers.set(id, peer);

    if (this.stream) {
      this.stream.getAudioTracks().forEach((t) => {
        const sender = pc.addTrack(t, this.stream);
        Object.assign(peer, { sender, track: t, sending: true });
        this.applyRule(peer, id);
        // Voice packets first when the connection is busy.
        try {
          const params = sender.getParameters();
          if (!params.encodings || !params.encodings.length) params.encodings = [{}];
          params.encodings.forEach((e) => { e.maxBitrate = onCellular() ? 20000 : 40000; e.networkPriority = 'high'; e.priority = 'high'; });
          sender.setParameters(params).catch(() => {});
        } catch { /* older browsers */ }
      });
    }

    pc.onicecandidate = (e) => {
      if (e.candidate) this.socket.emit('rtc', { to: id, data: { type: 'ice', candidate: e.candidate } });
    };
    pc.ontrack = (e) => this.attachAudio(id, e.streams[0] || new MediaStream([e.track]));
    pc.onconnectionstatechange = () => {
      const st = pc.connectionState;
      clearTimeout(peer.restartTimer);
      if (st === 'disconnected') {
        // Often a network blip that heals by itself; if not, renegotiate the route (no new call).
        peer.restartTimer = setTimeout(() => { if (pc.connectionState === 'disconnected') this.restart(id); }, RESTART_AFTER_MS);
      } else if (st === 'failed') {
        if (!peer.restarted) this.restart(id);
        else {
          this.closePeer(id);
          setTimeout(() => this.reconcile(this.roomPlayers), 2000);
        }
      } else if (st === 'connected') peer.restarted = false;
    };
    return peer;
  }

  async call(id) {
    const peer = this.createPeer(id);
    if (!this.stream) peer.pc.addTransceiver('audio', { direction: 'recvonly' });
    const offer = await peer.pc.createOffer();
    await peer.pc.setLocalDescription({ type: offer.type, sdp: tuneOpus(offer.sdp) });
    this.socket.emit('rtc', { to: id, data: { type: 'offer', sdp: peer.pc.localDescription } });
  }

  /** ICE restart: find a new network path for an existing call. The caller side drives it. */
  async restart(id) {
    const peer = this.peers.get(id);
    if (!peer) return;
    peer.restarted = true;
    if (this.myId < id) {
      try {
        const offer = await peer.pc.createOffer({ iceRestart: true });
        await peer.pc.setLocalDescription({ type: offer.type, sdp: tuneOpus(offer.sdp) });
        this.socket.emit('rtc', { to: id, data: { type: 'offer', sdp: peer.pc.localDescription, restart: true } });
      } catch { this.closePeer(id); setTimeout(() => this.reconcile(this.roomPlayers), 1000); }
    } else this.socket.emit('rtc', { to: id, data: { type: 'restart' } });
  }

  async onSignal(from, data) {
    if (!this.enabled || !data || isBlocked(from)) return;
    let peer = this.peers.get(from);
    if (data.type === 'restart') { if (peer && this.myId < from) this.restart(from); return; }
    if (data.type === 'offer') {
      // An ICE restart keeps the call (and its audio nodes); a new offer replaces it.
      if (peer && !data.restart) this.closePeer(from);
      if (!peer || !data.restart) peer = this.createPeer(from);
      await peer.pc.setRemoteDescription(data.sdp);
      await this.flushIce(peer);
      const answer = await peer.pc.createAnswer();
      await peer.pc.setLocalDescription({ type: answer.type, sdp: tuneOpus(answer.sdp) });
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
    panner.panningModel = 'equalpower'; // switched to HRTF while they're close (update())
    panner.distanceModel = 'linear';
    panner.refDistance = 1.2;
    panner.maxDistance = 16;
    panner.rolloffFactor = 1;
    const analyser = this.ctx.createAnalyser();
    analyser.fftSize = 512;
    src.connect(analyser);
    const wall = audio.muffler(audio.bus('voice'));
    const gain = this.ctx.createGain();
    gain.gain.value = this.mutes.has(id) ? 0 : 1;
    src.connect(gain).connect(panner).connect(wall.input);
    peer.gain = gain;
    peer.wall = wall;
    peer.panner = panner;
    peer.analyser = analyser;
    peer.source = src;
  }

  closePeer(id) {
    const peer = this.peers.get(id);
    if (!peer) return;
    try { peer.pc.close(); } catch { /* ignore */ }
    if (peer.source) peer.source.disconnect();
    clearTimeout(peer.restartTimer);
    if (peer.panner) peer.panner.disconnect();
    if (peer.wall) peer.wall.disconnect();
    if (peer.audioEl) peer.audioEl.srcObject = null;
    this.world.setSpeaking(id, false);
    this.peers.delete(id);
  }

  /** Every frame: move each voice to its avatar's head. */
  update() {
    if (!this.ctx || !this.enabled) return;
    const now = performance.now();
    if (now - (this.lastUpdate || 0) < 33) return; // 30 times a second is plenty
    this.lastUpdate = now;
    const me = this.world.getHeadPosition(this.myId);
    this.peers.forEach((peer, id) => {
      if (!peer.panner) return;
      const head = this.world.getHeadPosition(id);
      if (!head) return;
      audio.setPosition(peer.panner, head, 0.05);
      peer.wall.set(head, 0.12); // muffled through walls, clearer through a doorway
      // Full 3D only for voices near you (HRTF is the expensive part of the audio graph).
      if (me) {
        const d = me.distanceTo(head);
        const model = d < HRTF_NEAR ? 'HRTF' : d > HRTF_FAR ? 'equalpower' : peer.panner.panningModel;
        if (peer.panner.panningModel !== model) peer.panner.panningModel = model;
      }
    });
  }

  measure() {
    const level = (an) => {
      if (!an) return 0;
      if (!this.meterBuf || this.meterBuf.length !== an.fftSize) this.meterBuf = new Float32Array(an.fftSize);
      const buf = this.meterBuf; // reused: no garbage 8 times a second per player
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
