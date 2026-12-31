// The bot in Mumble: each stv.tf host says which channels it wants the bot in (requested on a
// match's page), and the bot sits in each, marked as recording, passing what is said to that match.
import { OptOuts } from "../optout.mjs";
import { forget } from "../stvtf/forget.mjs";
import { homeOf, keyFor, originOf } from "../stvtf/match.mjs";
import { JobPoller } from "./poller.mjs";
import { startSession } from "./session.mjs";

/**
 * Asks each of `hosts` which channels are wanted and joins them, each with its own key of `keys`.
 * `anywhere`: a server may be on this machine or its network. `own`: this machine's addresses,
 * where none is joined. `identities`: the bot's certificates. `ended`: the channels it stays out
 * of. `optouts`: those who asked not to be recorded. Its `stop` leaves every channel.
 * @param {{ hosts: string[]; keys: import("../stvtf/match.mjs").Keys; anywhere: boolean; own?: import("./own.mjs").Own; identities?: import("./certs.mjs").Identities; ended?: import("./ended.mjs").Ended; optouts?: OptOuts }} o
 * @returns {{ stop: (why: string) => Promise<unknown> }}
 */
export function startMumble({ hosts, keys, anywhere, own, identities, ended, optouts = new OptOuts(null) }) {
  // Someone who asks to be forgotten is, at the stv.tf that holds who is who.
  const home = homeOf(hosts);
  const forgets = (/** @type {string} */ id) => forget({ home, key: keyFor(keys, home) }, id);
  const pollers = hosts.map(host => {
    const origin = originOf(host);
    const key = keyFor(keys, origin);
    return new JobPoller({
      origin,
      key,
      ended,
      start: (job, onStatus) =>
        startSession(job, onStatus, { key, anywhere, own, identities, optouts, forget: forgets }),
    });
  });
  for (const poller of pollers) poller.run();
  return { stop: why => Promise.all(pollers.map(poller => poller.stop(why))) };
}
