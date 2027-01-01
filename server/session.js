'use strict';

/**
 * Poker scoreboard for one lobby session (since the lobby was created).
 * Separate from the all-time bankroll in store.js.
 *
 *   Profit     = chips now + chips in the current pot − chips they started the session with − rebuys
 *   Rebuys     = how many times they bought back in this session
 *   Total Loss = chips lost in hands this session (the sum of every losing hand's net result)
 *
 * Because there is no rake, the profits of everyone on the board always add up to zero
 * whenever no hand is in progress.
 */
class SessionBoard {
  constructor() {
    this.rows = new Map(); // id -> row
    this.order = 0;
  }

  row(id) { return this.rows.get(id) || null; }

  /** Player sat at the poker table with `chips`. */
  sit(id, name, chips) {
    let r = this.rows.get(id);
    if (!r) {
      r = { id, name, start: chips, rebuys: 0, rebuyChips: 0, lost: 0, chips, seated: true, joined: this.order++ };
      this.rows.set(id, r);
      return r;
    }
    // Back for more. If their saved balance changed elsewhere (another lobby) since they stood up
    // here, that isn't this table's profit or loss.
    r.start += chips - r.chips;
    r.chips = chips;
    r.name = name;
    r.seated = true;
    return r;
  }

  /** Player stood up (or left the lobby) with `chips` in front of them. */
  stand(id, chips) {
    const r = this.rows.get(id);
    if (!r) return;
    r.chips = chips;
    r.seated = false;
  }

  rebuy(id, amount) {
    const r = this.rows.get(id);
    if (!r) return;
    r.rebuys += 1;
    r.rebuyChips += amount;
    r.chips += amount;
  }

  /**
   * A hand finished. summary.players: [{ id, put, won, chips }] where `chips` is their stack
   * after the hand, or null if they had already left the table.
   */
  handEnd(summary) {
    summary.players.forEach((p) => {
      const r = this.rows.get(p.id);
      if (!r) return;
      const net = p.won - p.put;
      if (net < 0) r.lost += -net;
      if (p.chips !== null && p.chips !== undefined) r.chips = p.chips;
    });
  }

  /** Maka spent or received away from the poker game (cigarettes, darts) while seated: not profit. */
  shift(id, delta) {
    const r = this.rows.get(id);
    if (!r) return;
    r.start += delta;
    r.chips += delta;
  }

  /** Keep a seated player's live stack in step (e.g. after a disconnect). */
  setChips(id, chips) { const r = this.rows.get(id); if (r) r.chips = chips; }

  /** Somebody deleted their account: the numbers stay (the profits add up), the name goes. */
  forget(id) {
    const r = this.rows.get(id);
    if (!r) return;
    this.rows.delete(id);
    this.rows.set(`gone-${r.joined}`, { ...r, id: `gone-${r.joined}`, name: 'Somebody', seated: false });
  }

  /**
   * Rows for display, biggest winner first.
   * live: { chipsOf(id) -> number|null (seated stack), potOf(id) -> chips they have in the current pot }
   */
  view(live = {}) {
    const chipsOf = live.chipsOf || (() => null);
    const potOf = live.potOf || (() => 0);
    return [...this.rows.values()]
      .map((r) => {
        const seatChips = chipsOf(r.id);
        const now = (seatChips === null || seatChips === undefined ? r.chips : seatChips) + potOf(r.id);
        return { id: r.id, name: r.name, profit: now - r.start - r.rebuyChips, rebuys: r.rebuys, lost: r.lost, seated: r.seated, joined: r.joined };
      })
      .sort((a, b) => b.profit - a.profit || a.joined - b.joined)
      .map(({ joined, ...rest }) => rest);
  }
}

module.exports = { SessionBoard };
