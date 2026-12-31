import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { Identities, identitiesOf } from "../src/mumble/certs.mjs";
import { tlsOptions } from "../src/mumble/client.mjs";
import { nameOf } from "../src/mumble/job.mjs";
import { startSession } from "../src/mumble/session.mjs";
import { OptOuts } from "../src/optout.mjs";
import { fake, lookupOf, welcomeIn } from "./fake-mumble.mjs";
import { fetchOf, tick, until } from "./stand.mjs";

/** @typedef {import("./fake-mumble.mjs").Server} Server */

test("the connection goes to that address, its name the server's for TLS", () => {
  assert.deepEqual(tlsOptions({ host: "mumble.example", address: "93.184.216.34", port: 1 }), {
    host: "93.184.216.34",
    port: 1,
    servername: "mumble.example",
    rejectUnauthorized: false,
    cert: undefined,
    key: undefined,
  });
  assert.equal(
    tlsOptions({ host: "93.184.216.34", address: "93.184.216.34" }).servername,
    undefined,
    "no name for an address",
  );
});

const job = (over = {}) => ({
  match: "m1",
  invite: "inv",
  host: "mumble.example",
  port: 64738,
  password: "pw",
  channel: "Team Comms",
  delay: 90,
  asked: 1,
  page: "https://stv.tf/w/m1/",
  voice: "https://stv.tf/w/m1/voice",
  ...over,
});

/**
 * A session on a made-up server, posting to a made-up stv.tf.
 * @param {Record<string, unknown>} [over] @param {Partial<import("../src/mumble/session.mjs").Options>} [options]
 */
function session(over = {}, options = {}) {
  /** @type {Server[]} */
  const servers = [];
  /** @type {{ frames: string[] }[]} */
  const posts = [];
  /** @type {string[]} */
  const statuses = [];
  /** @type {string[]} */
  const states = [];
  /** @type {string[]} */
  const logged = [];
  const s = startSession(job(over), (state, text) => void (states.push(state), statuses.push(text)), {
    key: "k",
    lookup: lookupOf(["93.184.216.34"]),
    pause: async () => {},
    wait: async () => {},
    print: line => void logged.push(line),
    connect: () => {
      const server = fake();
      servers.push(server);
      return server.connect();
    },
    fetch: fetchOf(
      async (url, init) => (posts.push(JSON.parse(init.body)), { ok: true, status: 200, text: async () => "ok" }),
    ),
    ...options,
  });
  return { s, servers, posts, statuses, states, logged, server: () => /** @type {Server} */ (servers.at(-1)) };
}
/** @param {Server} server @param {number} n */
const talk = (server, n) => {
  for (let i = 0; i < n; i++) server.send("UDPTunnel", Buffer.from([0x80, 9, i, 2, 0x78, i]));
};

/** A session in its channel. */
async function joined() {
  const w = session();
  await until(() => w.servers.length);
  welcomeIn(w.server());
  await until(() => w.statuses.length);
  return w;
}

test("once told to leave, nothing more is passed on", async () => {
  const w = await joined();
  talk(w.server(), 3);
  await tick();
  const left = w.s.leave("done");
  talk(w.server(), 10);
  await left;
  for (let n = 0; n < 10; n++) await tick();
  assert.equal(w.posts.flatMap(p => p.frames).length, 3);
});

test("leaving resolves once the connection is closed, joined or not yet", async () => {
  const w = await joined();
  const left = w.s.leave("done");
  assert.ok(left instanceof Promise);
  await left;
  assert.equal(w.server().closed, true);
  assert.deepEqual(
    w
      .server()
      .sent("TextMessage")
      .map(m => m.message)
      .at(-1),
    "Leaving: done",
  );

  const early = session();
  await until(() => early.servers.length);
  await early.s.leave("done");
  assert.equal(early.server().closed, true);
});

test("a name in use is taken with a letter after it", async () => {
  const w = session();
  for (let n = 1; n <= 2; n++) {
    await until(() => w.servers.length === n);
    w.server().send("Reject", { type: 5, reason: "Username already in use" });
  }
  await until(() => w.servers.length === 3);
  await until(() => w.server().sent("Authenticate").length);
  assert.deepEqual(
    w.servers.map(s => s.sent("Authenticate")[0].username),
    ["stv.tf-m1", "stv.tf-m1-b", "stv.tf-m1-c"],
  );
  welcomeIn(w.server());
  await until(() => w.statuses.length);
  assert.equal(w.statuses.at(-1), "Team Comms · 1");
  await w.s.leave("done");
});

test("with a certificate it signs in by that one's name, says where it is listed, and gives it back", async () => {
  const ids = new Identities(identitiesOf(readFileSync(new URL("fixtures/mumble-certs.b64", import.meta.url), "utf8")));
  const w = session({}, { identities: ids });
  await until(() => w.servers.length);
  // The certificate's name is registered to another on this server: it tries the match's name next.
  w.server().send("Reject", { type: 3, reason: "Wrong certificate or password for existing user" });
  await until(() => w.servers.length === 2);
  await until(() => w.server().sent("Authenticate").length);
  assert.deepEqual(
    w.servers.map(s => s.sent("Authenticate")[0].username),
    ["stv.tf", "stv.tf-m1"],
  );
  welcomeIn(w.server());
  await until(() => w.statuses.length);
  assert.deepEqual(w.server().sent("UserState").at(-1), {
    session: 2,
    comment: "stv.tf voice bot · https://stv.tf/mumble",
  });
  assert.equal(ids.take("93.184.216.34:64738")?.name, "stv.tf-2", "the first is in use there");
  await w.s.leave("done");
  await tick();
  assert.equal(ids.take("93.184.216.34:64738")?.name, "stv.tf", "free once it left");
});

test("told to leave while joining, it says nothing more", async () => {
  const w = session();
  await until(() => w.servers.length);
  await w.s.leave("moved");
  for (let n = 0; n < 10; n++) await tick();
  assert.deepEqual(w.statuses, []);
});

test("each match's channel has a name of its own on a server, with no space in it", () => {
  const one = {
    match: "5d4f1b22ac95fbb47505b19a2c24b994",
    host: "h",
    port: 1,
    password: "",
    channel: "c",
    delay: 0,
    invite: "i",
    voice: "",
    page: "",
  };
  assert.equal(nameOf(one), "stv.tf-5d4f1b");
  assert.equal(nameOf({ ...one, slot: 1 }), "stv.tf-5d4f1b");
  assert.equal(nameOf({ ...one, slot: 2 }), "stv.tf-5d4f1b-2");
  assert.notEqual(nameOf(one), nameOf({ ...one, match: "aaaaaa22ac95fbb47505b19a2c24b994" }));
});

test("a server on this network is joined only when the bot is told it may be", async () => {
  const here = session({}, { lookup: lookupOf(["10.0.0.1"]) });
  await until(() => here.statuses.length);
  assert.deepEqual(here.statuses, ["Could not join: private address"]);
  assert.equal(here.servers.length, 0);
  const lan = session({}, { lookup: lookupOf(["10.0.0.1"]), anywhere: true });
  await until(() => lan.servers.length);
  await lan.s.leave("done");
});

test("how it goes is logged when it changes, and the key never", async () => {
  const w = await joined();
  await w.s.leave("done");
  assert.deepEqual(
    w.logged.map(l => l.replace(/^.*→ \S+: /, "")),
    ["Team Comms · 1", "Leaving: done"],
  );
  assert.ok(
    w.logged.every(l => l.startsWith("stvtf-voice-bot: mumble:mumble.example:Team_Comms → https://stv.tf/w/m1/")),
  );
  assert.ok(!w.logged.join("\n").includes("Bearer"));
});

test("someone who tells it optout is not recorded, here or the next time; optin, and they are again", async () => {
  const optouts = new OptOuts(null);
  /** @type {{ id: string; name: string }[][]} */
  const people = [];
  const w = session({}, { optouts, forget: async () => true });
  const s2 = startSession(job({ match: "m2" }), (state, text, there) => void people.push(there ?? []), {
    key: "k",
    lookup: lookupOf(["93.184.216.34"]),
    connect: () => (w.servers.push(fake()), w.server().connect()),
    fetch: fetchOf(async () => ({ ok: true, status: 200, text: async () => "ok" })),
    print: () => {},
    optouts,
  });
  await until(() => w.servers.length === 2);
  w.servers.forEach(welcomeIn);
  await until(() => w.statuses.length && people.length);
  const [server] = w.servers;
  assert.match(server.sent("TextMessage")[0].message ?? "", /^Recording for .* · opt out: !optout$/);
  server.send("TextMessage", { actor: 9, channel_id: [5], message: "<p>!optout</p>" });
  await until(() => w.statuses.at(-1) === "Team Comms · 0");
  assert.deepEqual(server.sent("TextMessage").at(-1), { session: [9], message: "Opted out" });
  assert.equal(optouts.has("mumble:cert:abc"), true, "by their certificate");
  talk(server, 4);
  for (let n = 0; n < 10; n++) await tick();
  assert.equal(w.posts.length, 0);
  // The same person in another match's channel: known there by their certificate.
  talk(w.servers[1], 4);
  for (let n = 0; n < 10; n++) await tick();
  assert.equal(w.posts.length, 0);
  server.send("TextMessage", { actor: 9, session: [2], message: "hello" });
  server.send("TextMessage", { actor: 9, session: [2], message: "optin" });
  await until(() => w.statuses.at(-1) === "Team Comms · 1");
  assert.deepEqual(server.sent("TextMessage").at(-1), { session: [9], message: "Opted in" });
  talk(server, 5);
  await until(() => w.posts.length);
  assert.equal(w.posts.flatMap(p => p.frames).length, 5);
  await Promise.all([w.s.leave("done"), s2.leave("done")]);
});

test("someone with no certificate opts out for as long as they stay; whoever comes after them is recorded", async () => {
  const optouts = new OptOuts(null);
  const w = session({}, { optouts, forget: async () => true });
  await until(() => w.servers.length);
  welcomeIn(w.server());
  await until(() => w.statuses.length);
  w.server().send("UserState", { session: 11, name: "guest", channel_id: 5 });
  w.server().send("TextMessage", { actor: 11, session: [2], message: "optout" });
  await until(() => w.server().sent("TextMessage").at(-1)?.message === "Opted out");
  assert.equal(optouts.has("mumble:mumble.example:session:11"), false, "nothing to know them by is kept");
  const talks = () => {
    for (let i = 0; i < 5; i++) w.server().send("UDPTunnel", Buffer.from([0x80, 11, i, 2, 0x78, i]));
  };
  talks();
  for (let n = 0; n < 10; n++) await tick();
  assert.equal(w.posts.length, 0);
  w.server().send("UserRemove", { session: 11 });
  w.server().send("UserState", { session: 11, name: "other", channel_id: 5 });
  talks();
  await until(() => w.posts.length);
  await w.s.leave("done");
});

test("someone who tells it unlink is forgotten at stv.tf, by who they are there", async () => {
  /** @type {string[]} */
  const forgotten = [];
  const w = session({}, { optouts: new OptOuts(null), forget: async id => (forgotten.push(id), id.includes("abc")) });
  await until(() => w.servers.length);
  welcomeIn(w.server());
  await until(() => w.statuses.length);
  w.server().send("UserState", { session: 11, name: "guest", channel_id: 5, user_id: 4 });
  w.server().send("TextMessage", { actor: 9, session: [2], message: "unlink" });
  await until(() => w.server().sent("TextMessage").at(-1)?.message === "Unlinked");
  w.server().send("TextMessage", { actor: 11, session: [2], message: "unlink" });
  await until(() => w.server().sent("TextMessage").at(-1)?.message === "Failed");
  assert.deepEqual(forgotten, ["mumble:cert:abc", "mumble:mumble.example:user:4"]);
  await w.s.leave("done");
});

test("what stv.tf is told says where the bot is: in, out again, or never in", async () => {
  const w = await joined();
  w.server().send("UserRemove", { session: 2, reason: "kicked" });
  await until(() => w.states.length === 2);
  assert.deepEqual(
    w.states.map((s, n) => [s, w.statuses[n]]),
    [
      ["in", "Team Comms · 1"],
      ["left", "Left: removed: kicked"],
    ],
  );
  const never = session({}, { lookup: lookupOf(["10.0.0.1"]) });
  await until(() => never.states.length);
  assert.deepEqual(never.states, ["failed"]);
});

test("a connection lost is joined again and its voice goes on; kicked, it stays out", async () => {
  const w = await joined();
  w.server().socket?.destroy();
  await until(() => w.servers.length === 2);
  assert.deepEqual(w.states, ["in", "connecting"]);
  welcomeIn(w.server());
  await until(() => w.states.length === 3);
  assert.deepEqual([w.states.at(-1), w.statuses.at(-1)], ["in", "Team Comms · 1"]);
  talk(w.server(), 5);
  await until(() => w.posts.length);
  assert.equal(w.posts.flatMap(p => p.frames).length, 5);
  w.server().send("UserRemove", { session: 2, reason: "kicked" });
  await until(() => w.states.length === 4);
  for (let n = 0; n < 10; n++) await tick();
  assert.equal(w.states.at(-1), "left");
  assert.equal(w.servers.length, 2, "not back where it was sent out");
});

test("a server that stays away is tried a number of times, then said to have failed", async () => {
  /** @type {number[]} */
  const waits = [];
  const w = session({}, { wait: async ms => void waits.push(ms) });
  await until(() => w.servers.length);
  welcomeIn(w.server());
  await until(() => w.statuses.length);
  for (let n = 1; w.states.at(-1) !== "failed"; n++) {
    assert.ok(n < 100, "it gives up");
    await until(() => w.servers.length === n || w.states.at(-1) === "failed");
    w.server().socket?.destroy();
  }
  assert.deepEqual(w.states, ["in", "connecting", "failed"]);
  assert.equal(w.statuses.at(-1), "Could not join: unreachable");
  assert.deepEqual(waits.slice(0, 6), [2000, 4000, 8000, 16000, 30000, 30000]);
  assert.equal(waits.length, w.servers.length - 1);
});

test("a server that refuses it when it comes back is not tried again", async () => {
  const w = await joined();
  w.server().socket?.destroy();
  await until(() => w.servers.length === 2);
  w.server().send("Reject", { type: 4, reason: "Wrong server password" });
  await until(() => w.states.at(-1) === "failed");
  for (let n = 0; n < 10; n++) await tick();
  assert.equal(w.servers.length, 2);
});

test("told to leave while it waits to join again, it leaves at once and joins no more", async () => {
  const w = session({}, { wait: (ms, signal) => new Promise(r => signal.addEventListener("abort", () => r())) });
  await until(() => w.servers.length);
  welcomeIn(w.server());
  await until(() => w.statuses.length);
  w.server().socket?.destroy();
  await until(() => w.states.at(-1) === "connecting");
  await w.s.leave("disconnected");
  for (let n = 0; n < 10; n++) await tick();
  assert.equal(w.servers.length, 1);
  assert.deepEqual(w.states, ["in", "connecting"]);
});

test("a name that does not resolve for a moment is tried again; an address it may not join is not", async () => {
  let asked = 0;
  /** @type {import("../src/mumble/address.mjs").Lookup} */
  const lookup = async (host, o) => {
    if (++asked === 2) throw Object.assign(new Error("getaddrinfo EAI_AGAIN"), { code: "EAI_AGAIN" });
    return lookupOf([asked < 4 ? "93.184.216.34" : "10.0.0.1"])(host, o);
  };
  const w = session({}, { lookup });
  await until(() => w.servers.length);
  welcomeIn(w.server());
  await until(() => w.statuses.length);
  w.server().socket?.destroy();
  await until(() => w.servers.length === 2);
  assert.equal(asked, 3);
  welcomeIn(w.server());
  await until(() => w.states.at(-1) === "in");
  w.server().socket?.destroy();
  await until(() => w.states.at(-1) === "failed");
  assert.equal(w.statuses.at(-1), "Could not join: private address");
  assert.equal(w.servers.length, 2);
});

/** A voice packet from session 9 holding `opus`, as the server tunnels it. @param {Buffer} opus */
const voiceOf = opus => Buffer.concat([Buffer.from([0x80, 9, 0, 0x80 | (opus.length >> 8), opus.length & 255]), opus]);

test("a packet larger than voice is, is not passed on", async () => {
  const w = await joined();
  // 60 ms in one packet may be three frames' size; more is nobody's voice.
  w.server().send("UDPTunnel", voiceOf(Buffer.alloc(4501, 0x78)));
  w.server().send("UDPTunnel", voiceOf(Buffer.alloc(1400, 0x78)));
  // A single frame that cannot be cut and is larger than stv.tf takes.
  w.server().send("UDPTunnel", voiceOf(Buffer.alloc(1501, 0x78)));
  for (let n = 0; n < 5; n++) await tick();
  await w.s.leave("done");
  assert.deepEqual(
    w.posts.flatMap(p => p.frames).map(f => Buffer.from(f, "base64").length),
    [1400],
  );
});

test("a server that keeps sending more voice than people say is left, and stays left", async t => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  const w = await joined();
  // No time passes: 5 s of it is a burst, the rest is too much.
  for (let n = 0; n < 2000; n++) w.server().send("UDPTunnel", voiceOf(Buffer.from([0x78, n & 255])));
  await until(() => w.states.at(-1) === "left");
  assert.equal(w.statuses.at(-1), "Left: too much voice");
  await until(() => w.server().closed);
  for (let n = 0; n < 5; n++) await tick();
  assert.equal(w.posts.flatMap(p => p.frames).length, 250, "what was within the burst");
  assert.equal(w.servers.length, 1, "it does not join again");
  await w.s.leave("done");
});

test("how a connection failed is in the log, and the page is told one thing for all", async () => {
  /** @type {((w: ReturnType<typeof session>) => void)[]} Refused, closed at once, and no Mumble server there. */
  const ways = [
    w => w.server().socket?.destroy(new Error("connect ECONNREFUSED 93.184.216.34:64738")),
    w => w.server().socket?.destroy(),
    w => w.server().socket?.emit("data", Buffer.from([0, 1, 0xff, 0xff, 0xff, 0xff])),
  ];
  /** @type {(string | undefined)[]} */
  const logs = [];
  for (const fail of ways) {
    const w = session();
    await until(() => w.servers.length);
    fail(w);
    await until(() => w.states.length);
    assert.deepEqual([w.states, w.statuses], [["failed"], ["Could not join: unreachable"]]);
    logs.push(w.logged.find(l => l.includes("Could not join") && !l.includes("unreachable")));
    await w.s.leave("done");
  }
  assert.match(logs[0] ?? "", /Could not join: connection failed \(connect ECONNREFUSED/);
  assert.match(logs[1] ?? "", /Could not join: connection /);
  assert.match(logs[2] ?? "", /Could not join: bad reply/);
  // What only a Mumble server says stays as it is.
  const w = session();
  await until(() => w.servers.length);
  w.server().send("Reject", { type: 4, reason: "Wrong server password" });
  await until(() => w.states.length);
  assert.deepEqual(w.statuses, ["Could not join: Wrong server password"]);
});

test("a server on the bot's own machine is not joined", async () => {
  const w = session({}, { own: { has: async ip => ip === "93.184.216.34" } });
  await until(() => w.states.length);
  assert.deepEqual([w.states, w.statuses, w.servers.length], [["failed"], ["Could not join: own address"], 0]);
});
