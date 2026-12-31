// Those who asked not to be recorded: none of their voice is passed on, and stv.tf is not told
// they are in a channel. By who they are where they talk (a Discord user id; in Mumble the id
// stv.tf knows them by), whichever server or match: "do not record me" is about the person, and
// one who opted out in one server would not think to do so again in the next. Kept in a file.
import { readFileSync, renameSync, writeFileSync } from "node:fs";
import { fault } from "./fault.mjs";

// The most kept: past it, nobody new can opt out until someone opts back in.
const MAX = 100_000;

export class OptOuts {
  /** @type {Set<string>} */
  #ids = new Set();

  /** @param {string | null} path The file they are kept in; null keeps them in memory only. @param {number} [max] */
  constructor(path, max = MAX) {
    this.path = path;
    this.max = max;
    if (!path) return;
    try {
      for (const id of JSON.parse(readFileSync(path, "utf8")))
        if (typeof id === "string" && this.#ids.size < max) this.#ids.add(id);
    } catch {
      // No file yet, or it cannot be read: nobody opted out.
    }
  }

  /** @param {string} id */
  has(id) {
    return this.#ids.has(id);
  }

  /** @param {string} id @returns {boolean} Whether they are opted out now: not when there is no room. */
  add(id) {
    if (this.#ids.has(id)) return true;
    if (this.#ids.size >= this.max) return false;
    this.#ids.add(id);
    this.#write();
    return true;
  }

  /** @param {string} id */
  remove(id) {
    if (this.#ids.delete(id)) this.#write();
  }

  #write() {
    if (!this.path) return;
    try {
      writeFileSync(`${this.path}.part`, JSON.stringify([...this.#ids]));
      renameSync(`${this.path}.part`, this.path);
    } catch (e) {
      fault(this.path, e);
    }
  }
}
