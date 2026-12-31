// Looks up the Steam account a Discord user linked on stv.tf (GET /voice/who). A known account
// is kept. For someone not linked it asks again after a minute, because they may link meanwhile.

import { monotonic } from "../clock.mjs";
import { discard } from "../http.mjs";

const ASK_AGAIN_MS = 60_000,
  ASK_MS = 3000;

export class Who {
  /** @param {{ url: string; key: string; fetch?: typeof fetch; now?: () => number }} o */
  constructor(o) {
    this.o = { fetch, now: monotonic, ...o };
    /** @type {Map<string, { steamid: string | null; at: number }>} */
    this.known = new Map();
    /** @type {Map<string, Promise<string | null>>} */
    this.asking = new Map();
  }

  /** @param {string} discord A Discord user id. @returns {Promise<string | null>} `[U:1:N]`, or null. */
  lookup(discord) {
    const k = this.known.get(discord);
    if (k && (k.steamid || this.o.now() - k.at < ASK_AGAIN_MS)) return Promise.resolve(k.steamid);
    // One request at a time per person: every frame of theirs asks.
    let asking = this.asking.get(discord);
    if (!asking) {
      asking = this.#ask(discord).finally(() => this.asking.delete(discord));
      this.asking.set(discord, asking);
    }
    return asking;
  }

  /** @param {string} discord */
  async #ask(discord) {
    let steamid = null;
    try {
      const r = await this.o.fetch(`${this.o.url}?discord=${encodeURIComponent(discord)}`, {
        headers: { Authorization: `Bearer ${this.o.key}` },
        signal: AbortSignal.timeout(ASK_MS),
        redirect: "error",
      });
      const body = r.ok ? /** @type {{ steamid?: unknown } | null} */ (await r.json()) : (await discard(r), null);
      if (typeof body?.steamid === "string") steamid = body.steamid;
    } catch {}
    this.known.set(discord, { steamid, at: this.o.now() });
    return steamid;
  }

  /** They unlinked: their account is known no longer. @param {string} discord */
  forget(discord) {
    this.known.delete(discord);
  }

  /** What is known of `discord` now, without asking. @param {string} discord */
  peek(discord) {
    return this.known.get(discord)?.steamid ?? null;
  }
}
