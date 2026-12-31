// Works out where a match's voice goes from a link someone gave. Only links on the configured
// hosts (`STVTF_HOSTS`) are accepted, so a key never goes anywhere else; and each host has its own
// key, which goes to that host only.

const LOCAL = /^(localhost|127\.0\.0\.1)(:\d+)?$/;
const SCHEMED = /^https?:\/\//;

/**
 * A host's origin: https, unless it is named with `http://` (a stv.tf at a LAN) or is a local one.
 * @param {string} host As in `STVTF_HOSTS`. @throws {TypeError} If it is no host.
 */
export const originOf = host =>
  new URL(SCHEMED.test(host) ? host : `${LOCAL.test(host) ? "http" : "https"}://${host}`).origin;

/** Whether `host` is one: a name or address, with a port or `http://` at most. @param {string} host */
export function isHost(host) {
  try {
    const url = new URL(SCHEMED.test(host) ? host : `https://${host}`);
    return !url.username && !url.password && url.pathname === "/" && !url.search && !url.hash;
  } catch {
    return false;
  }
}

/** The key each host takes voice with, by the host's origin. @typedef {Map<string, string>} Keys */

/**
 * The key for the host `url` is on.
 * @param {Keys} keys @param {string} url @throws {Error} If that host has none: nothing is sent to it.
 */
export function keyFor(keys, url) {
  const key = keys.get(new URL(url).origin);
  if (!key) throw new Error(`no key for ${new URL(url).host}`);
  return key;
}

// The first host is where people link their Steam account, so the bot asks there who someone
// is, whichever region a match is on.
/** @param {string[]} hosts */
export const homeOf = hosts => originOf(hosts[0]);

/**
 * A link as a URL, if it is on one of `hosts`, over that host's scheme (without one, it gets it).
 * @param {string} link @param {string[]} hosts @returns {URL | null}
 */
function urlOn(link, hosts) {
  const schemed = SCHEMED.test(link);
  let url;
  try {
    url = new URL(schemed ? link : `https://${link}`);
  } catch {
    return null;
  }
  for (const host of hosts) {
    const origin = new URL(originOf(host));
    if (!schemed && origin.host === url.host) url.protocol = origin.protocol;
    if (url.origin === origin.origin) return url;
  }
  return null;
}

/**
 * @param {string} link A match (`/w/<id>/`) or room (`/r/<id>/`) page on stv.tf, with or without `https://`.
 * @param {string[]} hosts The hosts voice may go to, as in `STVTF_HOSTS`.
 * @returns {{ voice: string; whoUrl: string; page: string; invite: string | null } | null}
 */
export function matchOf(link, hosts) {
  const url = urlOn(link, hosts);
  if (!url) return null;
  const m = url.pathname.match(/^\/([wr])\/([0-9a-z]{1,64})(\/|$)/);
  if (!m) return null;
  const page = `${url.origin}/${m[1]}/${m[2]}/`;
  // The invite stv.tf gave to whoever started the match, or to a caster. stv.tf takes no voice
  // without it.
  const invite = url.searchParams.get("voice");
  return {
    voice: `${page}voice`,
    whoUrl: `${homeOf(hosts)}/voice/who`,
    page,
    invite: invite && /^[0-9a-f]{8,64}$/.test(invite) ? invite : null,
  };
}
