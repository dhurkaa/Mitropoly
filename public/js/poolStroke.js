/**
 * Drag back, let go: how far you dragged is how hard you shoot. No DOM in here, so tests can use it.
 *
 * Distances are CSS pixels, which have the same size whatever the screen's resolution, and only the
 * distance counts: not the speed, not how many events it came in, not the size of the window.
 */
export const MOUSE_FULL = 240; // a full-power drag with the mouse or trackpad
export const TOUCH_FULL = 150; // … with a finger (it has to fit on a phone held sideways)
export const DEAD = 6;         // closer than this to where you started is 0%: a mere click never shoots
const SOFTEST = 0.02;          // the softest shot the server knows
const EASE = 1.4;              // above 1: more room for the soft shots

/** Distance dragged back → power: 0, or 0.02 … 1 in whole per cent (what the meter says is what you get). */
export function powerOf(px, full) {
  if (!(px >= DEAD)) return 0;
  const k = Math.min(1, (px - DEAD) / (full - DEAD));
  return Math.round((SOFTEST + (1 - SOFTEST) * k ** EASE) * 100) / 100;
}

export class Stroke {
  /** by: 'mouse' | 'slide' | 'table', whoever began it has to end it. */
  constructor(by, full) { Object.assign(this, { by, full, back: 0, power: 0, mark: 0 }); }
  /** How far the cue is drawn back, 0 … 1. */
  get drawn() { return this.back / this.full; }
  /** The hand moved this far back (negative: forward again). True: the meter passed a quarter. */
  move(d) {
    this.back = Math.max(0, Math.min(this.full, this.back + d));
    this.power = powerOf(this.back, this.full);
    const pct = this.power * 100;
    const was = this.mark;
    while (pct + 1e-6 >= (this.mark + 1) * 25) this.mark += 1;
    while (this.mark && pct < this.mark * 25 - 2) this.mark -= 1; // (a little slack: a hand that trembles on 25% ticks once)
    return this.mark !== was;
  }
}
