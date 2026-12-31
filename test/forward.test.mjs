import assert from "node:assert/strict";
import { test } from "node:test";
import { Forwarder } from "../src/stvtf/forward.mjs";
import { fetchOf, tick, unread } from "./stand.mjs";

/** A post's body, as the forwarder sends it. @typedef {{ id: string; invite?: string; steamid: string | null; discord: string; name: string; channel?: string; frames: string[]; delay: number; late: number }} Body */

const speaker = { steamid: "[U:1:5]", id: "1", name: "a" };

/**
 * A fetch that records what was posted and answers as told.
 * @param {(n: number) => { status: number; text: string } | Promise<{ status: number; text: string }>} answer
 */
function fake(answer = () => ({ status: 200, text: "held until tick 1" })) {
  /** @type {{ url: string; auth: string; body: Body }[]} */
  const posts = [];
  const fetch = fetchOf(async (url, init) => {
    const body = JSON.parse(init.body);
    posts.push({ url, auth: init.headers.Authorization, body });
    const a = await answer(posts.length);
    return { status: a.status, ok: a.status < 300, text: async () => a.text };
  });
  return { posts, fetch };
}

test("frames go five at a time, in order, with the speaker, the delay and the key", async () => {
  const { posts, fetch } = fake();
  const f = new Forwarder({ url: "https://stv.tf/w/x/voice", key: "k", delay: 90, fetch });
  for (let i = 0; i < 12; i++) f.add(speaker, Buffer.from([i]));
  await f.flush();
  assert.deepEqual(
    posts.map(p => p.body.frames.length),
    [5, 5, 2],
  );
  assert.deepEqual(
    posts.flatMap(p => p.body.frames).map(b => Buffer.from(b, "base64")[0]),
    [...Array(12).keys()],
  );
  assert.deepEqual(
    [posts[0].auth, posts[0].body.steamid, posts[0].body.delay, posts[0].url],
    ["Bearer k", "[U:1:5]", 90, "https://stv.tf/w/x/voice"],
  );
});

test("each speaker has batches of their own", async () => {
  const { posts, fetch } = fake();
  const f = new Forwarder({ url: "u", key: "k", delay: 0, fetch });
  f.add(speaker, Buffer.from([1]));
  f.add({ steamid: null, id: "2", name: "coach" }, Buffer.from([2]));
  await f.flush();
  assert.equal(posts.length, 2);
  assert.deepEqual([posts[1].body.steamid, posts[1].body.discord, posts[1].body.name], [null, "2", "coach"]);
});

test("slow posts keep their order", async () => {
  // The first answers only after a few turns, once the rest have come.
  const { posts, fetch } = fake(async n => {
    for (let t = 0; t < (n === 1 ? 5 : 0); t++) await tick();
    return { status: 200, text: "ok" };
  });
  const f = new Forwarder({ url: "u", key: "k", delay: 90, fetch });
  for (let i = 0; i < 10; i++) f.add(speaker, Buffer.from([i]));
  await f.flush();
  assert.deepEqual(
    posts.flatMap(p => p.body.frames).map(b => Buffer.from(b, "base64")[0]),
    [...Array(10).keys()],
  );
});

test("a match that is gone, or a refused key, stops it and says why", async () => {
  for (const [status, why] of /** @type {[number, RegExp][]} */ ([
    [404, /ended/],
    [401, /key/],
  ])) {
    const { posts, fetch } = fake(() => ({ status, text: "" }));
    let stopped = "";
    const f = new Forwarder({ url: "u", key: "k", delay: 90, fetch, onStop: w => (stopped = w) });
    for (let i = 0; i < 10; i++) f.add(speaker, Buffer.from([i]));
    await f.flush();
    assert.equal(posts.length, 1, "no more after the first refusal");
    assert.match(stopped, why);
    assert.equal(f.stopped, true);
  }
});

/** A clock that only waiting moves on: what a forwarder is given as `now` and `wait`. */
function clock() {
  const c = { t: 0, now: () => c.t, wait: async (/** @type {number} */ ms) => void (c.t += ms) };
  return c;
}

test("a post that failed (the site away, restarting, no stream yet) goes again, in order, saying how long it waited", async () => {
  const troubles = [
    { status: 503, text: "restarting" },
    { status: 409, text: "no stream yet" },
  ];
  const { posts, fetch } = fake(n => {
    if (n === 1) throw new Error("connection refused");
    return troubles[n - 2] ?? { status: 200, text: "ok" };
  });
  const { now, wait } = clock();
  const f = new Forwarder({ url: "u", key: "k", delay: 90, fetch, now, wait });
  for (let i = 0; i < 10; i++) f.add(speaker, Buffer.from([i]));
  await f.flush();
  assert.equal(f.stopped, false);
  assert.deepEqual(
    posts.map(p => [Buffer.from(p.body.frames[0], "base64")[0], p.body.late]),
    [
      [0, 0],
      [0, 1],
      [0, 2],
      [0, 3],
      [5, 3],
    ],
    "the first until it is taken, a second apart, then the next",
  );
  assert.equal(f.sent, 10);
});

test("stopped, a post that fails is not tried again, and what waits goes with it", async () => {
  const { posts, fetch } = fake(() => ({ status: 503, text: "restarting" }));
  const { now, wait } = clock();
  const f = new Forwarder({ url: "u", key: "k", delay: 90, fetch, now, wait });
  for (let i = 0; i < 10; i++) f.add(speaker, Buffer.from([i]));
  await f.stop();
  assert.equal(posts.length, 1);
  assert.equal(f.waiting.length, 0);
});

test("what waited longer than its delay is dropped: its moment on the stream is past", async () => {
  let away = true;
  const { posts, fetch } = fake(() => (away ? { status: 503, text: "" } : { status: 200, text: "ok" }));
  const { now, wait } = clock();
  const f = new Forwarder({ url: "u", key: "k", delay: 10, fetch, now, wait });
  for (let i = 0; i < 5; i++) f.add(speaker, Buffer.from([i]));
  await f.flush();
  assert.equal(posts.length, 11, "tried for its 10 s");
  away = false;
  for (let i = 5; i < 10; i++) f.add(speaker, Buffer.from([i]));
  await f.flush();
  assert.deepEqual([posts.length, Buffer.from(posts[11].body.frames[0], "base64")[0], posts[11].body.late], [12, 5, 0]);
});

test("what waits of a speaker goes onto their own last post while they talk on, whoever spoke meanwhile", async () => {
  /** @type {Body[]} */
  const posts = [];
  /** @type {(() => void)[]} */
  const answers = [];
  const fetch = fetchOf((url, init) => {
    posts.push(JSON.parse(init.body));
    return new Promise(r => answers.push(() => r({ status: 200, ok: true, text: async () => "held" })));
  });
  const c = clock();
  const f = new Forwarder({ url: "u", key: "k", delay: 90, fetch, now: c.now, wait: c.wait });
  const other = { steamid: null, id: "2", name: "b" };
  const say = (/** @type {typeof other | typeof speaker} */ who) => {
    for (let i = 0; i < 5; i++) f.add(who, Buffer.from([i]));
  };
  say(speaker);
  await tick();
  for (const who of [speaker, other, speaker]) say(who);
  // A silence longer than TOGETHER_MS: what comes after it goes in a post of its own.
  c.t += 300;
  say(speaker);
  for (let n = 0; n < 4; n++) {
    await tick();
    answers.shift()?.();
  }
  await f.flush();
  assert.deepEqual(
    posts.map(p => [p.discord, p.frames.length]),
    [
      ["1", 5],
      ["1", 10],
      ["2", 5],
      ["1", 5],
    ],
  );
});

test("stopped, what is batched still goes, and no more is taken", async () => {
  const { posts, fetch } = fake();
  const f = new Forwarder({ url: "u", key: "k", delay: 90, fetch });
  for (let i = 0; i < 7; i++) f.add(speaker, Buffer.from([i]));
  await f.stop();
  f.add(speaker, Buffer.from([7]));
  await f.flush();
  assert.deepEqual(
    posts.map(p => p.body.frames.length),
    [5, 2],
  );
});

test("the delay can change as it goes", async () => {
  const { posts, fetch } = fake();
  const f = new Forwarder({ url: "u", key: "k", delay: 90, fetch });
  f.add(speaker, Buffer.from([1]));
  await f.flush();
  f.delay = 0;
  f.add(speaker, Buffer.from([2]));
  await f.flush();
  assert.deepEqual(
    posts.map(p => p.body.delay),
    [90, 0],
  );
});

test("posts say which voice channel the speaker is in", async () => {
  const { posts, fetch } = fake();
  const f = new Forwarder({ url: "https://stv.tf/w/x/voice", key: "k", delay: 90, channel: "42", fetch });
  f.add(speaker, Buffer.from([1]));
  await f.flush();
  assert.equal(posts[0].body.channel, "42");
});

test("what waits behind a slow post goes as one post a speaker, and a post has a time limit", async () => {
  /** @type {{ body: Body; signal?: AbortSignal }[]} */
  const posts = [];
  /** @type {(() => void)[]} */
  const answers = [];
  const fetch = fetchOf((url, init) => {
    posts.push({ body: JSON.parse(init.body), signal: init.signal });
    return new Promise(r => answers.push(() => r({ status: 200, ok: true, text: async () => "held" })));
  });
  const f = new Forwarder({ url: "u", key: "k", delay: 90, fetch });
  for (let i = 0; i < 5; i++) f.add(speaker, Buffer.from([i]));
  await tick();
  for (let i = 5; i < 20; i++) f.add(speaker, Buffer.from([i]));
  const done = f.flush();
  await tick();
  assert.equal(posts.length, 1, "one at a time");
  assert.ok(posts[0].signal instanceof AbortSignal);
  answers[0]();
  await tick();
  answers[1]();
  await done;
  assert.deepEqual(
    posts.map(p => p.body.frames.length),
    [5, 15],
  );
  assert.deepEqual(
    posts.flatMap(p => p.body.frames).map(b => Buffer.from(b, "base64")[0]),
    [...Array(20).keys()],
  );
});

test("posts carry the invite, and a refused one stops it", async () => {
  const { posts, fetch } = fake(() => ({ status: 403, text: "not invited" }));
  let why = "";
  const f = new Forwarder({ url: "u", key: "k", delay: 90, invite: "abc", fetch, onStop: w => (why = w) });
  f.add(speaker, Buffer.from([1]));
  await f.flush();
  assert.equal(posts[0].body.invite, "abc");
  assert.match(why, /invite/);
  assert.equal(f.stopped, true);
});

test("behind a slow post, speakers taking turns add nothing to wait on but what waits", async () => {
  /** @type {(() => void)[]} */
  const answers = [];
  let posts = 0;
  const fetch = fetchOf(
    () => (posts++, new Promise(r => answers.push(() => r({ status: 200, ok: true, text: async () => "" })))),
  );
  const f = new Forwarder({ url: "u", key: "k", delay: 90, fetch, now: () => 0 });
  for (let i = 0; i < 5; i++) f.add(speaker, Buffer.from([i]));
  await tick();
  const posting = f.posting;
  const other = { steamid: null, id: "2", name: "b" };
  for (let n = 0; n < 1000; n++) for (let i = 0; i < 5; i++) f.add(n % 2 ? speaker : other, Buffer.from([i]));
  assert.equal(f.posting, posting, "one loop drains them all");
  assert.equal(f.waiting.length, 168, "each one's 2500 frames, 30 to a post");
  for (let n = 0; n < 400 && answers.length; n++) {
    answers.shift()?.();
    await tick();
  }
  await f.flush();
  assert.equal(posts, 169);
});

test("an answer that stops it is let go of unread", async () => {
  const body = unread();
  const f = new Forwarder({
    url: "u",
    key: "k",
    delay: 90,
    fetch: fetchOf(async () => ({ status: 404, ok: false, body })),
  });
  f.add(speaker, Buffer.from([1]));
  await f.flush();
  assert.equal(body.cancelled, true);
});

/** A team talking all at once for `ms`, the clock `c` moving with them. @param {Forwarder} f @param {{ t: number }} c @param {number} ms */
function teamTalks(f, c, ms) {
  const team = [...Array(6).keys()].map(n => ({ steamid: null, id: String(n), name: `p${n}` }));
  for (const end = c.t + ms; c.t < end; c.t += 100)
    for (const who of team) for (let i = 0; i < 5; i++) f.add(who, Buffer.from([i]));
}

test("the site away for half a minute, none of a team's voice within the delay is lost", async () => {
  let away = true;
  const { posts, fetch } = fake(() => (away ? { status: 503, text: "" } : { status: 200, text: "ok" }));
  const c = { t: 0 };
  let again = () => {};
  const wait = () => new Promise(r => (again = () => r(undefined)));
  const f = new Forwarder({ url: "u", key: "k", delay: 90, fetch, now: () => c.t, wait });
  teamTalks(f, c, 1000);
  await tick();
  teamTalks(f, c, 29_000);
  away = false;
  again();
  await f.flush();
  assert.equal(f.sent, 6 * 50 * 30, "every frame of 30 s");
  assert.equal(posts[1].body.late, 30, "the oldest says how long it waited");
});

test("the site staying away, what waits is no more than the delay's worth", async () => {
  const { fetch } = fake(() => ({ status: 503, text: "" }));
  const c = { t: 0 };
  const f = new Forwarder({ url: "u", key: "k", delay: 10, fetch, now: () => c.t, wait: () => new Promise(() => {}) });
  teamTalks(f, c, 1000);
  await tick();
  teamTalks(f, c, 59_000);
  const frames = f.waiting.reduce((n, w) => n + w.frames.length, 0);
  assert.ok(frames <= 6 * 50 * 10.2 && frames >= 6 * 50 * 9.8, `${frames} frames wait`);
  assert.ok(c.t - f.waiting[0].at <= 10_100);
});

test("however long the delay, what waits has a limit in bytes, and the oldest goes first", async () => {
  const { fetch } = fake(() => ({ status: 503, text: "" }));
  const c = { t: 0 };
  const f = new Forwarder({ url: "u", key: "k", delay: 300, fetch, now: () => c.t, wait: () => new Promise(() => {}) });
  const waits = () => f.waiting.reduce((n, w) => n + w.frames.reduce((m, frame) => m + frame.length, 0), 0);
  // Small frames: a team's 200 s all waits, 60,000 frames of it.
  teamTalks(f, c, 1000);
  await tick();
  teamTalks(f, c, 199_000);
  assert.ok(f.waiting.reduce((n, w) => n + w.frames.length, 0) > 59_000);
  // The largest frames there are, 2000 characters each: no more than 8 MB of them.
  const loud = Buffer.alloc(1500, 7);
  for (const end = c.t + 100_000; c.t < end; c.t += 100) for (let i = 0; i < 5; i++) f.add(speaker, loud);
  assert.ok(waits() <= 8 << 20 && waits() > (8 << 20) - 70_000, `${waits()} bytes wait`);
  assert.equal(
    waits(),
    f.waiting.reduce((n, w) => n + w.size, 0),
    "counted as it is",
  );
  assert.ok(c.t - (f.waiting.at(-1)?.until ?? 0) <= 100, "the newest is kept");
});

test("a frame larger than stv.tf takes is not posted, nor does it cost the others their post", async () => {
  const { posts, fetch } = fake();
  const f = new Forwarder({ url: "u", key: "k", delay: 0, fetch });
  f.add(speaker, Buffer.alloc(1500, 1));
  f.add(speaker, Buffer.alloc(1501, 2));
  f.add(speaker, Buffer.from([3]));
  await f.flush();
  assert.deepEqual(
    posts.flatMap(p => p.body.frames).map(b => b.length),
    [2000, 4],
  );
});

test("a post that goes again says it is the same one, so stv.tf can tell it took it already", async () => {
  // The first is taken, but its answer is lost: the forwarder cannot know.
  const { posts, fetch } = fake(n => {
    if (n === 1) throw new Error("timed out");
    return { status: 200, text: "ok" };
  });
  const { now, wait } = clock();
  const f = new Forwarder({ url: "u", key: "k", delay: 90, fetch, now, wait });
  for (let i = 0; i < 10; i++) f.add(speaker, Buffer.from([i]));
  await f.flush();
  const ids = posts.map(p => p.body.id);
  assert.match(ids[0], /^[0-9a-f]{16}-1$/);
  assert.deepEqual([ids[1], ids[2]], [ids[0], ids[0].replace(/1$/, "2")]);
  const other = new Forwarder({ url: "u", key: "k", delay: 90, fetch, now, wait });
  other.add(speaker, Buffer.from([1]));
  await other.flush();
  assert.notEqual(posts[3].body.id.split("-")[0], ids[0].split("-")[0], "another channel's are its own");
});

test("what is said while a post waits to go again is not added to it: stv.tf may have it already", async () => {
  /** @type {() => void} */
  let again = () => {};
  const { posts, fetch } = fake(n => (n === 1 ? { status: 503, text: "" } : { status: 200, text: "ok" }));
  const f = new Forwarder({
    url: "u",
    key: "k",
    delay: 90,
    fetch,
    now: () => 0,
    wait: () => new Promise(r => (again = () => r(undefined))),
  });
  for (let i = 0; i < 5; i++) f.add(speaker, Buffer.from([i]));
  for (let n = 0; n < 5; n++) await tick();
  for (let i = 5; i < 10; i++) f.add(speaker, Buffer.from([i]));
  again();
  await f.flush();
  assert.deepEqual(
    posts.map(p => [p.body.id.split("-")[1], p.body.frames.length]),
    [
      ["1", 5],
      ["1", 5],
      ["2", 5],
    ],
  );
});

test("the system clock set back does not make a post earlier than it was said", async t => {
  let wall = 1_000_000;
  t.mock.method(Date, "now", () => wall);
  const { posts, fetch } = fake(n => {
    wall -= 60_000;
    return n === 1 ? { status: 503, text: "restarting" } : { status: 200, text: "ok" };
  });
  const f = new Forwarder({ url: "u", key: "k", delay: 90, fetch, wait: async () => {} });
  for (let i = 0; i < 5; i++) f.add(speaker, Buffer.from([i]));
  await f.flush();
  assert.equal(posts.length, 2);
  assert.ok(posts[1].body.late >= 0, `late ${posts[1].body.late}`);
});
