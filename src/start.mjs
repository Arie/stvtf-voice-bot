// Starts the bot's parts as its settings say: Discord, and Mumble unless it is off.
import { Identities } from "./mumble/certs.mjs";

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
export function start({ hosts, key, token, mumble, anywhere, state, certs }, parts, onLoginFailed) {
  const running = [parts.discord({ hosts, key, token, state, onLoginFailed })];
  if (mumble) running.push(parts.mumble({ hosts, key, anywhere, identities: new Identities(certs) }));
  return { stop: why => Promise.all(running.map(part => part.stop(why))) };
}
