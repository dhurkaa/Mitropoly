'use strict';

/**
 * The weather in Mitrovica for the club's windows, from Open-Meteo (free, no key). Only the town's
 * coordinates are sent. Asked for every 15 minutes, and only while somebody is in a lobby.
 * The free service is for games that carry no advertising and sell no subscriptions (a tip jar is fine, says
 * https://open-meteo.com/en/terms). Anything more commercial needs a plan: its key goes into OPEN_METEO_KEY.
 * The data is CC BY 4.0: the credit with a link is in the Legal pages and under the map, and has to stay.
 * WEATHER=off: never asked, the sky stays clear. If the service can't be reached, the last answer stays.
 */
const ASK = '/v1/forecast?latitude=42.89&longitude=20.87&current=weather_code';
const address = (key = process.env.OPEN_METEO_KEY) => (key ? `https://customer-api.open-meteo.com${ASK}&apikey=${encodeURIComponent(key)}` : `https://api.open-meteo.com${ASK}`);
const EVERY_MS = 15 * 60 * 1000;

/** WMO weather codes → what the windows can show. */
function kindOf(code) {
  const c = Number(code);
  if (c === 0 || c === 1) return 'clear';
  if (c === 2 || c === 3) return 'cloudy';
  if (c === 45 || c === 48) return 'fog';
  if ((c >= 71 && c <= 77) || c === 85 || c === 86) return 'snow';
  if (c >= 95) return 'storm';
  if (c >= 51 && c <= 82) return 'rain';
  return 'clear';
}

class Weather {
  constructor({ get = globalThis.fetch, anybody, tell, now = Date.now }) { Object.assign(this, { get, anybody, tell, now, kind: 'clear', at: -Infinity }); }
  async tick() {
    if (this.busy || !this.anybody() || this.now() - this.at < EVERY_MS) return;
    this.busy = true;
    this.at = this.now();
    try {
      const r = await this.get(address(), { signal: AbortSignal.timeout(8000) });
      if (!r.ok) return;
      const kind = kindOf((await r.json()).current.weather_code);
      if (kind !== this.kind) { this.kind = kind; this.tell(kind); }
    } catch { /* no network: the sky stays as it is */ } finally { this.busy = false; }
  }
}

module.exports = { Weather, address, kindOf, EVERY_MS };
