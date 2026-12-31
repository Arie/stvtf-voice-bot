// The bot's settings, from its environment: DISCORD_TOKEN (without it, the bot is in Mumble
// only); STVTF_VOICE_KEY (the key stv.tf accepts voice with); STVTF_HOSTS (the stv.tf hosts voice and the key may go to, comma separated;
// required, so the key goes to no site its operator did not name; over https, or plain http to
// one named with `http://`, as at a LAN); STVTF_MUMBLE=0 (it joins no Mumble channels: for a second
// bot, as only one may answer what stv.tf wants in Mumble); STVTF_MUMBLE_ANYWHERE=1 (a
// Mumble server may be on this machine or its network: for testing, and at a LAN); STVTF_STATE (a
// file that lists the Discord channels the bot is in, so it rejoins them after a restart; without
// it, it rejoins none); STVTF_MUMBLE_STATE (a file that lists the Mumble channels it was sent out
// of or could not join, so it stays out of them after a restart; without it, it rejoins them);
// STVTF_OPTOUT (a file that lists those who asked not to be recorded; without it they are
// forgotten when it stops); STVTF_MUMBLE_CERTS (its Mumble certificates, see src/mumble/certs.mjs).
import { identitiesOf } from "./mumble/certs.mjs";
import { isHost } from "./stvtf/match.mjs";

/** @typedef {{ hosts: string[]; key: string; token: string | null; mumble: boolean; anywhere: boolean; state: string | null; mumbleState: string | null; optout: string | null; certs: import("./mumble/certs.mjs").Identity[] }} Settings */

/**
 * @param {Record<string, string | undefined>} env
 * @returns {Settings}
 * @throws {Error} Saying what is missing or invalid.
 */
export function config(env) {
  const key = env.STVTF_VOICE_KEY ?? "";
  const token = env.DISCORD_TOKEN || null;
  const mumble = env.STVTF_MUMBLE !== "0";
  if (!key) throw new Error("set STVTF_VOICE_KEY");
  if (!token && !mumble) throw new Error("set DISCORD_TOKEN, or leave Mumble on");
  const hosts = (env.STVTF_HOSTS ?? "")
    .split(",")
    .map(h => h.trim())
    .filter(Boolean);
  if (!hosts.length) throw new Error("set STVTF_HOSTS");
  const bad = hosts.find(h => !isHost(h));
  if (bad) throw new Error(`STVTF_HOSTS: ${bad} is no host`);
  let certs;
  try {
    certs = env.STVTF_MUMBLE_CERTS ? identitiesOf(env.STVTF_MUMBLE_CERTS) : [];
  } catch (e) {
    throw new Error(`STVTF_MUMBLE_CERTS: ${/** @type {Error} */ (e).message}`, { cause: e });
  }
  return {
    hosts,
    key,
    token,
    mumble,
    anywhere: env.STVTF_MUMBLE_ANYWHERE === "1",
    state: env.STVTF_STATE || null,
    mumbleState: env.STVTF_MUMBLE_STATE || null,
    optout: env.STVTF_OPTOUT || null,
    certs,
  };
}
