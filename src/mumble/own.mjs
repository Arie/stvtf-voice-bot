// The addresses of the machine the bot runs on: those of its network interfaces, and those of
// the names in STVTF_OWN_HOSTS (its public name: in a container, or behind NAT, the interfaces do
// not have the public address). No Mumble server is joined there, so a request on stv.tf cannot
// point the bot at its own host's ports.
import dns from "node:dns/promises";
import net from "node:net";
import os from "node:os";
import { monotonic } from "../clock.mjs";

// How long the names' addresses are kept before they are looked up again.
const KEPT_MS = 300_000;

export class Own {
  /** @type {net.BlockList | null} */
  #list = null;
  #at = 0;

  /**
   * @param {string[]} hosts Names or addresses, as in STVTF_OWN_HOSTS.
   * @param {{ lookup?: import("./address.mjs").Lookup; interfaces?: () => ReturnType<typeof os.networkInterfaces>; now?: () => number }} [o] For tests.
   */
  constructor(hosts, o = {}) {
    this.hosts = hosts;
    /** @type {import("./address.mjs").Lookup} */
    this.lookup = o.lookup ?? dns.lookup;
    this.interfaces = o.interfaces ?? os.networkInterfaces;
    this.now = o.now ?? monotonic;
  }

  /**
   * Whether `ip` is one of this machine's.
   * @param {string} ip @throws {Error} If a name's addresses are not known: nothing can be said of `ip`.
   */
  async has(ip) {
    const now = this.now();
    if (!this.#list || now - this.#at > KEPT_MS) {
      try {
        this.#list = await this.#look();
        this.#at = now;
      } catch {
        // The names do not resolve now: the addresses of before stand, if there are any.
        if (!this.#list) throw new Error("cannot check address");
      }
    }
    return this.#list.check(ip, net.isIPv6(ip) ? "ipv6" : "ipv4");
  }

  async #look() {
    const list = new net.BlockList();
    const add = (/** @type {string} */ ip) => list.addAddress(ip, net.isIPv6(ip) ? "ipv6" : "ipv4");
    for (const of of Object.values(this.interfaces())) for (const a of of ?? []) add(a.address.replace(/%.*$/, ""));
    for (const host of this.hosts) for (const a of await this.lookup(host, { all: true })) add(a.address);
    return list;
  }
}
