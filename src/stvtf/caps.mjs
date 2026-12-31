// How much voice a channel may send: nobody talks faster than time passes, so each speaker may
// send a second of sound a second, and a channel as much as SPEAKERS talking at once, with
// bursts for what a slow connection delivers at once. What is over, or larger than a packet of
// voice is, is dropped. A channel that keeps sending too much is one to leave (`flooded`): a
// Mumble server can be anyone's, and may send anything.
import { monotonic } from "../clock.mjs";
import { opusDuration } from "../mumble/voice.mjs";

/** The largest packet of 20 ms that stv.tf takes (2000 characters of base64), in bytes. */
export const MAX_FRAME_BYTES = 1500;

// A speaker's sound in ms a second, and the burst; as many speakers at once, and so many known.
const SPEAKER_MS = 1000,
  SPEAKER_BURST_MS = 5000,
  SPEAKERS = 16,
  MAX_SPEAKERS = 256;
// The least a packet counts for in ms: Mumble's shortest, whatever it claims to hold.
const MIN_MS = 10;
// Flooded: more than FLOOD packets dropped within FLOOD_MS.
const FLOOD = 1000,
  FLOOD_MS = 10_000;

/** An allowance that fills at `rate` a second up to `burst`. */
class Bucket {
  /** @param {number} rate @param {number} burst @param {number} now */
  constructor(rate, burst, now) {
    this.rate = rate;
    this.burst = burst;
    this.left = burst;
    this.at = now;
  }

  /** How much is left at `now`. @param {number} now */
  fill(now) {
    this.left = Math.min(this.burst, this.left + ((now - this.at) * this.rate) / 1000);
    this.at = now;
    return this.left;
  }

  /** Takes `n` if there is that much left. @param {number} n @param {number} now */
  take(n, now) {
    if (this.fill(now) < n) return false;
    this.left -= n;
    return true;
  }
}

export class Caps {
  /** @param {{ maxBytes?: number; now?: () => number }} [o] `maxBytes`: the largest packet taken. */
  constructor({ maxBytes = MAX_FRAME_BYTES, now = monotonic } = {}) {
    this.maxBytes = maxBytes;
    this.now = now;
    this.all = new Bucket(SPEAKER_MS * SPEAKERS, SPEAKER_BURST_MS * SPEAKERS, now());
    /** @type {Map<string | number, Bucket>} By speaker. */
    this.speakers = new Map();
    /** How many were dropped since `since`. */
    this.dropped = 0;
    this.since = now();
  }

  /** Whether this packet of `speaker`'s is passed on. @param {string | number} speaker @param {Buffer} opus */
  admit(speaker, opus) {
    const now = this.now();
    if (opus.length <= this.maxBytes && this.#take(speaker, Math.max(opusDuration(opus), MIN_MS), now)) return true;
    if (now - this.since > FLOOD_MS) [this.since, this.dropped] = [now, 0];
    this.dropped++;
    return false;
  }

  /** @param {string | number} speaker @param {number} ms @param {number} now */
  #take(speaker, ms, now) {
    let bucket = this.speakers.get(speaker);
    if (!bucket) {
      if (this.speakers.size >= MAX_SPEAKERS) this.#forgetIdle(now);
      if (this.speakers.size >= MAX_SPEAKERS) return false;
      this.speakers.set(speaker, (bucket = new Bucket(SPEAKER_MS, SPEAKER_BURST_MS, now)));
    }
    // The speaker's first: one who is over takes nothing from the rest.
    return bucket.take(ms, now) && this.all.take(ms, now);
  }

  /** Forgets the speakers who have their whole allowance again. @param {number} now */
  #forgetIdle(now) {
    for (const [speaker, bucket] of this.speakers) if (bucket.fill(now) >= bucket.burst) this.speakers.delete(speaker);
  }

  /** Whether the channel keeps sending more than it may. */
  get flooded() {
    return this.dropped > FLOOD;
  }
}
