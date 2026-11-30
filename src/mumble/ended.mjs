// The Mumble channels the bot was sent out of (kicked, moved) or could not join, kept in a file:
// started again, it stays out of them until they are asked for anew.
import { createHash } from "node:crypto";
import { readFileSync, renameSync, writeFileSync } from "node:fs";
import { fault } from "../fault.mjs";

/** What stands for a text in the file, so that a server's password is not in it. @param {string} text */
export const markOf = text => createHash("sha256").update(text).digest("hex");

export class Ended {
  /** @type {Map<string, string>} By which channel wanted it is: the mark of the asking that ended. */
  #marks = new Map();

  /** @param {string | null} path The file they are saved in; null keeps them in memory only. */
  constructor(path) {
    this.path = path;
    if (!path) return;
    try {
      const saved = /** @type {unknown} */ (JSON.parse(readFileSync(path, "utf8")));
      for (const [id, mark] of Object.entries(saved ?? {})) if (typeof mark === "string") this.#marks.set(id, mark);
    } catch {
      // No file yet, or it cannot be read: none ended.
    }
  }

  get size() {
    return this.#marks.size;
  }

  /** @param {string} id @param {string} mark */
  has(id, mark) {
    return this.#marks.get(id) === mark;
  }

  /** @param {string} id @param {string} mark */
  add(id, mark) {
    if (this.has(id, mark)) return;
    this.#marks.set(id, mark);
    this.#write();
  }

  /** Forgets those whose id starts with `prefix`, except the ones in `wanted` (id to mark) as they are now. @param {string} prefix @param {Map<string, string>} wanted */
  keep(prefix, wanted) {
    let changed = false;
    for (const [id, mark] of this.#marks)
      if (id.startsWith(prefix) && wanted.get(id) !== mark) changed = this.#marks.delete(id);
    if (changed) this.#write();
  }

  #write() {
    if (!this.path) return;
    try {
      writeFileSync(`${this.path}.part`, JSON.stringify(Object.fromEntries(this.#marks)));
      renameSync(`${this.path}.part`, this.path);
    } catch (e) {
      fault(this.path, e);
    }
  }
}
