'use strict';

/**
 * Whoever made the game: one password in the server's settings (CREATOR_PASSWORD), typed once on each
 * phone or computer they play on. That player is then a Diamond member who can refill their Maka.
 *
 * The password itself is never kept or sent anywhere. What is saved with the player is a mark made from
 * it and their own ID: worthless on another player's record, and worthless once the password is changed.
 */

const crypto = require('crypto');
const { promisify } = require('util');
const { limiter } = require('./rateLimit');

const MIN_LENGTH = 8;
const MAX_LENGTH = 200;
const SALT = 'mak-pub-creator';
const scrypt = promisify(crypto.scrypt);
/** Phones add spaces, and can write the same letter in two ways. */
const clean = (v) => (typeof v === 'string' ? v.normalize('NFKC').trim() : '');

class Creator {
  constructor(password = process.env.CREATOR_PASSWORD, now = Date.now) {
    const pw = clean(password);
    if (pw && (pw.length < MIN_LENGTH || pw.length > MAX_LENGTH)) console.warn(`[creator] CREATOR_PASSWORD is off: it needs ${MIN_LENGTH} to ${MAX_LENGTH} characters`);
    this.key = pw.length >= MIN_LENGTH && pw.length <= MAX_LENGTH ? crypto.scryptSync(pw, SALT, 32) : null;
    // Ten wrong passwords, then one a minute, for everybody together: a limit for each connection
    // would be gone with a new connection.
    this.allow = limiter(now, { guess: [10, 1 / 60] });
    this.bag = {};
  }

  get on() { return Boolean(this.key); }

  mark(id) { return crypto.createHmac('sha256', this.key).update(id).digest('hex'); }

  /** Did this saved player give the password that is set now? */
  knows(rec) { return Boolean(this.key && rec && rec.progress && rec.progress.creator && rec.progress.creator === this.mark(rec.id)); }

  /** Throws unless it is the password. Only wrong ones count towards the limit. */
  async check(password) {
    if (!this.on) throw new Error('There is no creator password on this server');
    const pw = clean(password);
    if (!pw) throw new Error('Type the password first');
    if (!this.allow(this.bag, 'guess')) throw new Error('Too many wrong passwords. Try again in a few minutes');
    if (pw.length > MAX_LENGTH || !crypto.timingSafeEqual(await scrypt(pw, SALT, 32), this.key)) throw new Error('Wrong password');
    this.bag.buckets.guess.tokens += 1;
  }
}

module.exports = { Creator };
