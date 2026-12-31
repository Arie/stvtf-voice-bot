// The bot's settings, from its environment: DISCORD_TOKEN (without it, the bot is in Mumble
// only); STVTF_HOSTS (the stv.tf hosts voice and a key may go to, comma separated; required, so
// a key goes to no site its operator did not name; over https, or plain http to one named with
// `http://`, as at a LAN); STVTF_BOT_KEYS (the key each host accepts voice with, as `host=key`
// pairs with commas or spaces between: a host is sent its own key only); STVTF_VOICE_KEY (the key
// for every host that has none of its own); STVTF_MUMBLE=0 (it joins no Mumble channels: for a second
// bot, as only one may answer what stv.tf wants in Mumble); STVTF_MUMBLE_ANYWHERE=1 (a
// Mumble server may be on this machine or its network: for testing, and at a LAN); STVTF_OWN_HOSTS
// (this machine's public names or addresses, comma separated: no Mumble server is joined there,
// nor at an address of its network interfaces); STVTF_STATE (a
// file that lists the Discord channels the bot is in, so it rejoins them after a restart; without
// it, it rejoins none); STVTF_MUMBLE_STATE (a file that lists the Mumble channels it was sent out
// of or could not join, so it stays out of them after a restart; without it, it rejoins them);
// STVTF_OPTOUT (a file that lists those who asked not to be recorded; without it they are
// forgotten when it stops); STVTF_MUMBLE_CERTS (its Mumble certificates, see src/mumble/certs.mjs).
import { identitiesOf } from "./mumble/certs.mjs";
import { isHost, originOf } from "./stvtf/match.mjs";

/** @typedef {{ hosts: string[]; keys: import("./stvtf/match.mjs").Keys; token: string | null; mumble: boolean; anywhere: boolean; ownHosts: string[]; state: string | null; mumbleState: string | null; optout: string | null; certs: import("./mumble/certs.mjs").Identity[] }} Settings */

/** What a setting lists, with commas between. @param {string | undefined} text */
const listOf = text =>
  (text ?? "")
    .split(",")
    .map(h => h.trim())
    .filter(Boolean);

/**
 * @param {Record<string, string | undefined>} env
 * @returns {Settings}
 * @throws {Error} Saying what is missing or invalid.
 */
export function config(env) {
  const token = env.DISCORD_TOKEN || null;
  const mumble = env.STVTF_MUMBLE !== "0";
  if (!env.STVTF_VOICE_KEY && !env.STVTF_BOT_KEYS) throw new Error("set STVTF_VOICE_KEY or STVTF_BOT_KEYS");
  if (!token && !mumble) throw new Error("set DISCORD_TOKEN, or leave Mumble on");
  const hosts = listOf(env.STVTF_HOSTS);
  if (!hosts.length) throw new Error("set STVTF_HOSTS");
  const bad = hosts.find(h => !isHost(h));
  if (bad) throw new Error(`STVTF_HOSTS: ${bad} is no host`);
  const keys = keysOf(hosts, env.STVTF_BOT_KEYS ?? "", env.STVTF_VOICE_KEY ?? "");
  let certs;
  try {
    certs = env.STVTF_MUMBLE_CERTS ? identitiesOf(env.STVTF_MUMBLE_CERTS) : [];
  } catch (e) {
    throw new Error(`STVTF_MUMBLE_CERTS: ${/** @type {Error} */ (e).message}`, { cause: e });
  }
  return {
    hosts,
    keys,
    token,
    mumble,
    anywhere: env.STVTF_MUMBLE_ANYWHERE === "1",
    ownHosts: listOf(env.STVTF_OWN_HOSTS),
    state: env.STVTF_STATE || null,
    mumbleState: env.STVTF_MUMBLE_STATE || null,
    optout: env.STVTF_OPTOUT || null,
    certs,
  };
}

/**
 * Each host's key, by its origin: its own from `pairs` (`host=key`, commas or spaces between;
 * one without a key counts as not there), else `shared`.
 * @param {string[]} hosts @param {string} pairs @param {string} shared
 * @returns {import("./stvtf/match.mjs").Keys}
 * @throws {Error} For a pair that names no host of `hosts` (said by its place: its text may be a
 *   key), and a host left without a key.
 */
function keysOf(hosts, pairs, shared) {
  const origins = hosts.map(originOf);
  /** @type {Map<string, string>} */
  const own = new Map();
  for (const [n, pair] of pairs
    .split(/[\s,]+/)
    .filter(Boolean)
    .entries()) {
    const at = pair.indexOf("=");
    const host = pair.slice(0, Math.max(at, 0));
    if (!host || !isHost(host) || !origins.includes(originOf(host)))
      throw new Error(`STVTF_BOT_KEYS: pair ${n + 1} names none of STVTF_HOSTS`);
    if (pair.length > at + 1) own.set(originOf(host), pair.slice(at + 1));
  }
  /** @type {import("./stvtf/match.mjs").Keys} */
  const keys = new Map();
  for (const [n, origin] of origins.entries()) {
    const key = own.get(origin) ?? shared;
    if (!key) throw new Error(`STVTF_BOT_KEYS: no key for ${hosts[n]}`);
    keys.set(origin, key);
  }
  return keys;
}
