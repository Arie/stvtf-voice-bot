// Starts the bot's parts as its settings say: Discord if it has a token, and Mumble unless it is
// off.
import { Identities } from "./mumble/certs.mjs";
import { Ended } from "./mumble/ended.mjs";
import { Own } from "./mumble/own.mjs";

/** A part of the bot that runs: its `stop` leaves every channel. @typedef {{ stop: (why: string) => Promise<unknown> }} Part */

/**
 * @param {import("./config.mjs").Settings} settings
 * @param {{
 *   discord: (o: Parameters<typeof import("./discord/bot.mjs").startDiscord>[0]) => Part;
 *   mumble: (o: Parameters<typeof import("./mumble/bot.mjs").startMumble>[0]) => Part;
 * }} parts
 * @param {(e: Error) => void} onLoginFailed Called if Discord rejects the token.
 * @returns {Part} All that was started.
 */
export function start(
  { hosts, keys, token, mumble, anywhere, ownHosts, state, mumbleState, certs },
  parts,
  onLoginFailed,
) {
  /** @type {Part[]} */
  const running = [];
  if (token) running.push(parts.discord({ hosts, keys, token, state, onLoginFailed }));
  if (mumble)
    running.push(
      parts.mumble({
        hosts,
        keys,
        anywhere,
        own: new Own(ownHosts),
        identities: new Identities(certs),
        ended: new Ended(mumbleState),
      }),
    );
  return { stop: why => Promise.all(running.map(part => part.stop(why))) };
}
