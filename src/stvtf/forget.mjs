// Asks stv.tf to forget someone, at their own asking: `POST <home>/voice/forget`, at the stv.tf
// that holds the Steam links and the list of who is who. It drops their link and what was said
// of who they are, in every region.

import { discard } from "../http.mjs";

const POST_MS = 3000;

/**
 * @param {{ home: string; key: string; fetch?: typeof fetch }} target `home`: that stv.tf's origin.
 * @param {string} id Who they are where they talk: a Discord user id, or in Mumble the id stv.tf knows them by.
 * @returns {Promise<boolean>} Whether stv.tf did.
 */
export async function forget(target, id) {
  try {
    const r = await (target.fetch ?? fetch)(`${target.home}/voice/forget`, {
      method: "POST",
      headers: { Authorization: `Bearer ${target.key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ id }),
      signal: AbortSignal.timeout(POST_MS),
      redirect: "error",
    });
    await discard(r);
    return r.ok;
  } catch {
    return false;
  }
}
