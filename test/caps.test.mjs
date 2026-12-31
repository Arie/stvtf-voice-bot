import assert from "node:assert/strict";
import { test } from "node:test";
import { Caps, MAX_FRAME_BYTES } from "../src/stvtf/caps.mjs";

// A packet of 20 ms (CELT, one frame), and how many of `n` from `speaker` are passed on.
const FRAME = Buffer.from([0x78, 1, 2]);
/** @param {Caps} caps @param {string | number} speaker @param {number} n */
const passed = (caps, speaker, n) => [...Array(n)].filter(() => caps.admit(speaker, FRAME)).length;

test("someone talking is passed on for as long as they talk, at the pace of speech", () => {
  const c = { t: 0 };
  const caps = new Caps({ now: () => c.t });
  let through = 0;
  // An hour, 50 packets a second.
  for (; c.t < 3_600_000; c.t += 20) through += passed(caps, "a", 1);
  assert.equal(through, 180_000);
  assert.equal(caps.flooded, false);
});

test("what comes faster than speech is dropped after a burst, each speaker on their own", () => {
  const c = { t: 0 };
  const caps = new Caps({ now: () => c.t });
  assert.equal(passed(caps, "a", 1000), 250, "5 s at once: what a slow connection may deliver");
  assert.equal(passed(caps, "b", 10), 10, "the next speaker is not short for it");
  c.t += 1000;
  assert.equal(passed(caps, "a", 1000), 50, "a second later, a second's worth");
});

test("a packet counts for the sound it holds, and never for less than 10 ms", () => {
  const c = { t: 0 };
  const caps = new Caps({ now: () => c.t });
  // 60 ms (SILK, one frame) a packet: 5 s is 83 of them.
  assert.equal([...Array(200)].filter(() => caps.admit("a", Buffer.from([0x18, 1]))).length, 83);
  // 2.5 ms a packet, or none at all: as 10 ms.
  assert.equal([...Array(1000)].filter(() => caps.admit("b", Buffer.from([0x80, 1]))).length, 500);
  assert.equal([...Array(1000)].filter(() => caps.admit("c", Buffer.alloc(0))).length, 500);
});

test("a packet larger than voice is, is dropped", () => {
  const caps = new Caps();
  assert.equal(caps.admit("a", Buffer.alloc(MAX_FRAME_BYTES, 0x78)), true);
  assert.equal(caps.admit("a", Buffer.alloc(MAX_FRAME_BYTES + 1, 0x78)), false);
  assert.equal(new Caps({ maxBytes: 4500 }).admit("a", Buffer.alloc(4500, 0x78)), true);
});

test("a channel passes on as much as 16 talking at once, however many it says are talking", () => {
  const c = { t: 0 };
  const caps = new Caps({ now: () => c.t });
  let through = 0;
  // A minute of 100 speakers, 50 packets a second each.
  for (; c.t < 60_000; c.t += 20) for (let s = 0; s < 100; s++) through += passed(caps, s, 1);
  assert.ok(through <= (60 + 5) * 16 * 50, `${through} passed`);
  assert.equal(caps.flooded, true);
});

test("people coming and going all evening are all heard", () => {
  const c = { t: 0 };
  const caps = new Caps({ now: () => c.t });
  for (let s = 0; s < 5000; s++, c.t += 6000) assert.equal(passed(caps, s, 50), 50, `speaker ${s}`);
  assert.equal(caps.flooded, false);
});

test("more speakers at once than a server has are not kept count of", () => {
  const caps = new Caps({ now: () => 0 });
  for (let s = 0; s < 256; s++) assert.equal(caps.admit(s, FRAME), true);
  assert.equal(caps.admit(256, FRAME), false);
  assert.equal(caps.speakers.size, 256);
});

test("a channel that keeps sending too much is flooded; a burst now and then is not", () => {
  const c = { t: 0 };
  const caps = new Caps({ now: () => c.t });
  // Twice in 20 s, 800 too many.
  passed(caps, "a", 250 + 800);
  assert.equal(caps.flooded, false);
  c.t += 10_001;
  passed(caps, "a", 250 + 800);
  assert.equal(caps.flooded, false);
  passed(caps, "a", 300);
  assert.equal(caps.flooded, true);
});

test("the system clock set back costs nobody their voice", t => {
  let wall = 1_000_000;
  t.mock.method(Date, "now", () => wall);
  const caps = new Caps();
  assert.equal(passed(caps, "a", 1), 1);
  wall -= 60_000;
  assert.equal(passed(caps, "a", 100), 100);
});
