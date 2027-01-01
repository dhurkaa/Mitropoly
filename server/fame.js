'use strict';

/**
 * The Wall of Fame: pictures taken in photo mode and pinned up in the hallway. They live in the
 * lobby's memory only (nothing is written to disk) and go when the lobby closes.
 *
 * Everybody gets the list; a picture itself is only sent to somebody who asks for it (up to 200 KB
 * each, so nobody has to download the whole wall to come in).
 */
const MAX = 18;
const MAX_CHARS = 200 * 1024;
const GAP_MS = 8000;
const JPEG = /^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/=]+$/;

class Fame {
  constructor(room) { this.room = room; this.list = []; this.seq = 0; }

  view() { return this.list.map(({ id, by, name, caption, at, stars }) => ({ id, by, name, caption, at, stars: [...stars] })); }
  send() { this.room.io.to(this.room.channel).emit('fame', this.view()); }

  pin(id, { image, caption } = {}) {
    const p = this.room.players.get(id);
    if (!p) throw new Error('Not in this lobby');
    if (typeof image !== 'string' || image.length > MAX_CHARS || !JPEG.test(image)) throw new Error('That picture can’t be pinned up');
    const now = this.room.now();
    if (now - (p.pinned || -Infinity) < GAP_MS) throw new Error('One picture at a time: wait a few seconds');
    p.pinned = now;
    const text = String(caption || '').replace(/[<>]/g, '').replace(/[\s\p{Cc}]+/gu, ' ').trim().slice(0, 40).trim();
    this.list.unshift({ id: ++this.seq, by: id, name: p.name, caption: text, at: now, image, stars: new Set() });
    // Full: the oldest picture nobody starred makes room, or else simply the oldest.
    if (this.list.length > MAX) {
      const old = [...this.list].slice(1).reverse();
      const out = old.find((f) => !f.stars.size) || old[0];
      this.list = this.list.filter((f) => f !== out);
    }
    this.room.progress.add(id, 'so.photos');
    this.send();
  }

  find(n) { const f = this.list.find((x) => x.id === Number(n)); if (!f) throw new Error('That picture is gone'); return f; }
  /** A star, or take it back. The picture with the most hangs in the frame of honour. */
  star(id, n) { const f = this.find(n); if (!f.stars.delete(id)) f.stars.add(id); this.send(); }
  /** Whoever took it, or the host, takes it down. */
  remove(id, n) {
    const f = this.find(n);
    if (f.by !== id && id !== this.room.hostId) throw new Error('Only the host or whoever took it can take it down');
    this.list = this.list.filter((x) => x !== f);
    this.send();
  }
  /** Somebody deleted their account: their pictures and their stars. */
  forget(id) {
    const had = this.list.length;
    this.list = this.list.filter((f) => f.by !== id);
    const stars = this.list.filter((f) => f.stars.delete(id)).length;
    if (stars || this.list.length !== had) this.send();
  }
}

module.exports = { Fame, MAX, MAX_CHARS };
