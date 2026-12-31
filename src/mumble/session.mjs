// The bot in one Mumble channel for one match: every speaker's voice is regrouped into packets
// of 20 ms and passed to stv.tf. Each speaker is identified by their certificate, or else by their
// registration on that server, so the match's page can assign them to a player and keep them there.
import { setTimeout as sleep } from "node:timers/promises";
import { Caps, MAX_FRAME_BYTES } from "../stvtf/caps.mjs";
import { Forwarder } from "../stvtf/forward.mjs";
import { logOf } from "../log.mjs";
import { OptOuts } from "../optout.mjs";
import { STATE } from "../stvtf/status.mjs";
import { PAGE } from "./certs.mjs";
import { BAD_REPLY, MumbleClient, voiceId } from "./client.mjs";
import { addressOf } from "./address.mjs";
import { channelOf, nameOf } from "./job.mjs";
import { Repacker20ms } from "./repack.mjs";
import { Requests } from "./requests.mjs";

// How often what waits is sent, and how often the page is told who is in the channel.
const FLUSH_MS = 100,
  STATUS_MS = 10_000;
// After a lost connection it joins again: after RETRY_MS, then twice as long each time up to
// RETRY_MAX_MS, RETRIES times at most (some 8 minutes).
const RETRY_MS = 2000,
  RETRY_MAX_MS = 30_000,
  RETRIES = 20;
// A packet holds up to 60 ms: three of the 20 ms it is regrouped into. And the most speakers
// whose packets are being regrouped.
const MAX_PACKET_BYTES = 3 * MAX_FRAME_BYTES,
  MAX_PACKERS = 256;
// Mumble's Reject.UsernameInUse, and WrongUserPW (the name is registered to another).
const IN_USE = 5,
  ANOTHERS = 3;
/** @typedef {(state: import("../stvtf/status.mjs").State, text: string, people?: { id: string; name: string }[]) => void} OnStatus */
/**
 * @typedef {{ key: string; anywhere?: boolean; own?: Pick<import("./own.mjs").Own, "has">; name?: string; identities?: import("./certs.mjs").Identities; lookup?: import("./address.mjs").Lookup; connect?: () => import("node:stream").Duplex;
 *   optouts?: import("../optout.mjs").OptOuts; forget?: (id: string) => Promise<boolean>;
 *   fetch?: typeof fetch; pause?: (ms: number) => Promise<void>; wait?: (ms: number, signal: AbortSignal) => Promise<void>;
 *   print?: (line: string) => void }} Options
 *   `optouts`: those who asked not to be recorded; `forget` asks stv.tf to forget someone.
 *   `lookup`, `connect`, `fetch`, `pause`, `wait` and `print` are for tests.
 */

/**
 * @param {import("./job.mjs").Job} job @param {OnStatus} onStatus @param {Options} o
 * @returns {import("./poller.mjs").Session}
 */
export function startSession(job, onStatus, o) {
  return new MumbleSession(job, onStatus, o);
}

class MumbleSession {
  /** @type {MumbleClient | null} */
  client = null;
  /** @type {ReturnType<typeof setInterval>[]} */
  timers = [];
  /** Whether it is done: told to leave, out, or never in. */
  gone = false;
  /** @type {Promise<void> | null} Once told to leave: resolves when the connection is closed. */
  closing = null;
  /** Aborted when told to leave: ends the wait before joining again. */
  leaving = new AbortController();
  /** @type {Map<number, Repacker20ms>} By the speaker's session on the server. */
  packers = new Map();
  /** How much voice the server may send. */
  caps = new Caps({ maxBytes: MAX_PACKET_BYTES });
  /** @type {string | undefined} */
  address;
  /** @type {ReturnType<import("./certs.mjs").Identities["take"]>} Its certificate, if any. */
  identity = null;

  /** @param {import("./job.mjs").Job} job @param {OnStatus} onStatus @param {Options} o */
  constructor(job, onStatus, o) {
    this.job = job;
    this.o = o;
    // Two logs: the session's status, and what stv.tf answers to voice posts. Each prints a line
    // when it changes.
    const where = `${channelOf(job)} → ${job.page}`;
    this.logStatus = logOf(where, o.print);
    /** @type {OnStatus} */
    this.onStatus = (state, text, people) => {
      this.logStatus(text);
      onStatus(state, text, people);
    };
    this.logAnswer = logOf(where, o.print);
    /** Those who asked not to be recorded. */
    this.optouts = o.optouts ?? new OptOuts(null);
    this.requests = new Requests({ optouts: this.optouts, forget: o.forget ?? (async () => false) });
    this.forwarder = new Forwarder({
      url: job.voice,
      key: o.key,
      delay: job.delay,
      invite: job.invite,
      fetch: o.fetch,
      channel: channelOf(job),
      onStop: why => this.leave(why),
      onAnswer: answer => this.logAnswer(answer),
    });
    /** @type {Promise<unknown>} The join in progress, or the wait to join again. */
    this.started = this.#start();
  }

  get delay() {
    return this.forwarder.delay;
  }

  set delay(d) {
    if (d === this.forwarder.delay) return;
    this.forwarder.delay = d;
    this.client?.say(`tv_delay: ${d} s${d ? "" : " (live)"}`);
  }

  /** @param {string} why @returns {Promise<void>} Once its connection is closed. */
  leave(why) {
    if (this.closing) return this.closing;
    this.logStatus(`Leaving: ${why}`);
    this.gone = true;
    this.leaving.abort();
    this.#stopTimers();
    this.forwarder.stop();
    this.closing = (async () => {
      if (this.client?.inChannel) {
        this.client.say(`Leaving: ${why}`);
        // The goodbye gets a moment to go out.
        await (this.o.pause ?? (ms => new Promise(r => setTimeout(r, ms))))(200);
      }
      this.client?.leave(why);
      // A join in progress ends once its connection is closed. One that has not begun (or waits
      // to join again) will not begin, because `gone` is set.
      await this.started;
      await this.client?.closed;
    })();
    return this.closing;
  }

  /** Who someone is, as stv.tf knows them. @param {{ id: string; session: number }} p */
  #idOf(p) {
    return voiceId(this.job.host, p);
  }

  /** Whether someone asked not to be recorded: nothing of theirs is passed on. @param {import("./server-state.mjs").Person | undefined} p */
  #quiet(p) {
    return !p || p.quiet === true || this.optouts.has(this.#idOf(p));
  }

  /** A message to the bot or its channel: someone opts out or back in, or has stv.tf forget them. @param {import("./server-state.mjs").Person | undefined} from @param {string} text */
  async #asked(from, text) {
    if (!from || !this.client?.inChannel || from.session === this.client.session) return;
    const answer = await this.requests.take(text, from, this.#idOf(from));
    if (answer === null || this.gone || !this.client?.inChannel) return;
    this.client.tell(from.session, answer);
    this.#reportStatus();
  }

  /** Tells stv.tf the status and who is in the channel. */
  #reportStatus() {
    const there = (this.client?.people() ?? []).filter(p => !this.#quiet(p));
    this.onStatus(
      STATE.in,
      `${this.job.channel} · ${there.length}`,
      there.map(p => ({ id: this.#idOf(p), name: p.name })),
    );
  }

  #stopTimers() {
    this.timers.splice(0).forEach(clearInterval);
  }

  /**
   * Joins the channel. Returns whether to try again: only with `again`, when no connection was made.
   * @param {boolean} [again]
   */
  async #start(again = false) {
    const { job } = this;
    this.identity = null;
    try {
      this.address = await addressOf(job.host, { lookup: this.o.lookup, anywhere: this.o.anywhere, own: this.o.own });
      // Keyed by address, so a server reached under two names counts as one.
      this.identity = this.o.identities?.take(`${this.address}:${job.port}`) ?? null;
      const client = await this.#join();
      if (client) this.#joined(client);
      return false;
    } catch (e) {
      return this.#failed(/** @type {Error} */ (e), again);
    } finally {
      // Its certificate is free once the connection is closed.
      const { identity } = this;
      void (this.client?.closed ?? Promise.resolve()).then(() => identity?.release());
    }
  }

  /** In the channel: it says it records, and reports who is there from now on. @param {MumbleClient} client */
  #joined(client) {
    const { job } = this;
    if (this.gone) return void client.leave("disconnected");
    // Lost again already: `#again` is on it.
    if (client.gone) return;
    if (this.identity) client.describe(`stv.tf voice bot · ${PAGE}`);
    client.say(`Recording for ${job.page} (${job.delay ? `delay ${job.delay} s` : "live"}) · opt out: !optout`);
    this.#reportStatus();
    this.timers.push(
      setInterval(() => this.forwarder.flush(), FLUSH_MS),
      setInterval(() => this.#reportStatus(), STATUS_MS),
    );
  }

  /**
   * A join failed. Returns whether to try again: with `again`, when no connection was made (one
   * that failed has `lost`; a name that did not resolve is a system error, with a `code`).
   * @param {Error & { lost?: boolean; code?: unknown }} e @param {boolean} again
   */
  #failed(e, again) {
    if (again && !this.gone && (e.lost || typeof e.code === "string")) return true;
    this.gone = true;
    void this.forwarder.stop();
    // If it was told to leave it reports nothing: another session may have taken its place by now.
    if (this.closing) return false;
    // How a connection failed (refused, timed out, closed, no Mumble server there) is for the log
    // only: told to the page, the bot would say which ports are open on any host.
    const unreachable = e.lost || e.message === BAD_REPLY;
    if (unreachable) this.logStatus(`Could not join: ${e.message}`);
    this.onStatus(STATE.failed, `Could not join: ${unreachable ? "unreachable" : e.message}`, []);
    return false;
  }

  /**
   * The connection was lost (the server restarted, the network failed): joins again until it is
   * in, is refused, or is out of tries. What is said meanwhile is not heard.
   * @param {string} why
   */
  async #again(why) {
    this.#stopTimers();
    void this.forwarder.flush();
    // The speakers' sessions on the server are new ones after this.
    this.packers.clear();
    this.caps = new Caps({ maxBytes: MAX_PACKET_BYTES });
    this.logStatus(`Lost: ${why}`);
    this.onStatus(STATE.connecting, "connecting", []);
    const wait =
      this.o.wait ??
      ((ms, signal) =>
        sleep(ms, undefined, { signal }).then(
          () => {},
          () => {},
        ));
    for (let n = 0; n < RETRIES; n++) {
      await wait(Math.min(RETRY_MS * 2 ** n, RETRY_MAX_MS), this.leaving.signal);
      if (this.gone || !(await this.#start(n < RETRIES - 1))) return;
    }
  }

  /** Joins the channel by the certificate's name; if that name is taken, by the match's; then that with a letter after. */
  async #join() {
    const own = this.o.name ?? nameOf(this.job);
    const names = [...(this.identity ? [this.identity.name] : []), own, `${own}-b`, `${own}-c`];
    for (const [n, name] of names.entries()) {
      if (this.gone) return null;
      const client = (this.client = this.#client(name));
      try {
        await client.join();
        return client;
      } catch (e) {
        const { reject } = /** @type {{ reject?: number }} */ (e);
        if ((reject !== IN_USE && reject !== ANOTHERS) || n === names.length - 1) throw e;
      }
    }
    return null;
  }

  /** @param {string} username */
  #client(username) {
    const { job } = this;
    const c = new MumbleClient({
      host: job.host,
      address: this.address,
      port: job.port,
      username,
      password: job.password || undefined,
      cert: this.identity?.cert,
      key: this.identity?.key,
      channel: job.channel,
      connect: this.o.connect,
      onVoice: v => this.#voice(v),
      onText: (from, text) => void this.#asked(from, text),
      onGone: (why, lost) => {
        // Only for a client that was in the channel: a failed join is reported by #start.
        if (this.gone || !c.inChannel) return;
        // Sent out (kicked, moved), it stays out. A connection lost is joined again.
        if (lost) return void (this.started = this.#again(why));
        this.gone = true;
        this.#stopTimers();
        this.forwarder.stop();
        this.onStatus(STATE.left, `Left: ${why}`, []);
      },
    });
    return c;
  }

  /** The server keeps sending more voice than people can say: out, and it stays out as when kicked. */
  #flooded() {
    this.gone = true;
    this.#stopTimers();
    void this.forwarder.stop();
    this.onStatus(STATE.left, "Left: too much voice", []);
    void this.client?.leave("too much voice");
  }

  /** @param {{ session: number; name: string; id: string; opus: Buffer; last: boolean }} v */
  #voice(v) {
    // What comes once told to leave is not passed on.
    if (this.gone || this.#quiet(this.client?.server.users.get(v.session))) return;
    if (!this.caps.admit(v.session, v.opus)) return void (this.caps.flooded && this.#flooded());
    let packer = this.packers.get(v.session);
    if (!packer) {
      // Too many to keep: all begin anew, short of a packet each at most.
      if (this.packers.size >= MAX_PACKERS) this.packers.clear();
      this.packers.set(v.session, (packer = new Repacker20ms()));
    }
    const who = { steamid: null, id: this.#idOf(v), name: v.name };
    for (const opus of [...packer.push(v.opus), ...(v.last ? packer.flush() : [])]) this.forwarder.add(who, opus);
  }
}
