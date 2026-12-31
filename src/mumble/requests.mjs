// What someone on a Mumble server asks of the bot for themselves, in a message to it or to its
// channel: `optout` (not to be recorded), `optin`, `unlink` (stv.tf forgets who they were said
// to be). With or without a `!` or `/` before it.

const WORDS = /** @type {const} */ (["optout", "optin", "unlink"]);

/** The word a message is, if it is one of them: a Mumble message is HTML. @param {string} message */
export function wordOf(message) {
  const text = message
    .replace(/<[^>]*>/g, "")
    .trim()
    .toLowerCase()
    .replace(/^[!/]/, "");
  return WORDS.find(w => w === text) ?? null;
}

// The most opt-outs kept, and the most people forgotten, at one channel's asking: a channel has
// no more people, and the server it is on is anyone's, so it could ask in any number of names.
const MAX_KEPT = 64;

/** What is asked of the bot in one channel. */
export class Requests {
  #kept = 0;
  #forgotten = 0;

  /** @param {{ optouts: import("../optout.mjs").OptOuts; forget: (id: string) => Promise<boolean> }} o */
  constructor(o) {
    this.o = o;
  }

  /**
   * Does what `from` asks in `message`, if it asks anything.
   * @param {string} message @param {import("./server-state.mjs").Person} from
   * @param {string} id Who they are to stv.tf.
   * @returns {Promise<string | null>} What to answer them; null when nothing was asked.
   */
  async take(message, from, id) {
    switch (wordOf(message)) {
      case "optout":
        // For this visit at least. Known by certificate or registration, also the next time.
        from.quiet = true;
        if (from.id && !this.o.optouts.has(id) && this.#kept++ < MAX_KEPT) this.o.optouts.add(id);
        return "Opted out";
      case "optin":
        from.quiet = false;
        this.o.optouts.remove(id);
        return "Opted in";
      case "unlink":
        return this.#forgotten++ < MAX_KEPT && (await this.o.forget(id)) ? "Unlinked" : "Failed";
      default:
        return null;
    }
  }
}
