// The bot in Mumble: each stv.tf host says which channels it wants the bot in (requested on a
// match's page), and the bot sits in each, marked as recording, passing what is said to that match.
import { OptOuts } from "../optout.mjs";
import { forget } from "../stvtf/forget.mjs";
import { homeOf, originOf } from "../stvtf/match.mjs";
import { JobPoller } from "./poller.mjs";
import { startSession } from "./session.mjs";

/**
 * Asks each of `hosts` which channels are wanted and joins them, using `key`. `anywhere`: a
 * server may be on this machine or its network. `identities`: the bot's certificates. `ended`:
 * the channels it stays out of. `optouts`: those who asked not to be recorded. Its `stop` leaves
 * every channel.
 * @param {{ hosts: string[]; key: string; anywhere: boolean; identities?: import("./certs.mjs").Identities; ended?: import("./ended.mjs").Ended; optouts?: OptOuts }} o
 * @returns {{ stop: (why: string) => Promise<unknown> }}
 */
export function startMumble({ hosts, key, anywhere, identities, ended, optouts = new OptOuts(null) }) {
  // Someone who asks to be forgotten is, at the stv.tf that holds who is who.
  const forgets = (/** @type {string} */ id) => forget({ home: homeOf(hosts), key }, id);
  const pollers = hosts.map(
    host =>
      new JobPoller({
        origin: originOf(host),
        key,
        ended,
        start: (job, onStatus) => startSession(job, onStatus, { key, anywhere, identities, optouts, forget: forgets }),
      }),
  );
  for (const poller of pollers) poller.run();
  return { stop: why => Promise.all(pollers.map(poller => poller.stop(why))) };
}
