import assert from "node:assert/strict";
import { test } from "node:test";
import { config } from "../src/config.mjs";

const env = { DISCORD_TOKEN: "t", STVTF_VOICE_KEY: "k", STVTF_HOSTS: "stv.example,na.stv.example" };

test("the hosts as said; a Mumble server anywhere only when said so", () => {
  assert.deepEqual(config(env), {
    hosts: ["stv.example", "na.stv.example"],
    keys: new Map([
      ["https://stv.example", "k"],
      ["https://na.stv.example", "k"],
    ]),
    token: "t",
    mumble: true,
    anywhere: false,
    ownHosts: [],
    state: null,
    mumbleState: null,
    optout: null,
    certs: [],
  });
  assert.equal(config({ ...env, STVTF_MUMBLE_ANYWHERE: "1" }).anywhere, true);
  assert.deepEqual(config({ ...env, STVTF_OWN_HOSTS: "bot.example, 203.0.113.9," }).ownHosts, [
    "bot.example",
    "203.0.113.9",
  ]);
  assert.equal(config({ ...env, STVTF_STATE: "/data/discord.json" }).state, "/data/discord.json");
  assert.equal(config({ ...env, STVTF_MUMBLE_STATE: "/data/mumble.json" }).mumbleState, "/data/mumble.json");
  assert.equal(config({ ...env, STVTF_OPTOUT: "/data/optout.json" }).optout, "/data/optout.json");
});

test("hosts with nothing between their commas are no hosts", () => {
  assert.deepEqual(config({ ...env, STVTF_HOSTS: "localhost:8090, ,stv.tf," }).hosts, ["localhost:8090", "stv.tf"]);
  assert.throws(() => config({ ...env, STVTF_HOSTS: " , " }), /STVTF_HOSTS/);
});

test("no key is no bot; no token is a bot in Mumble only, as at a LAN", () => {
  assert.throws(() => config({ ...env, STVTF_VOICE_KEY: undefined }), /STVTF_VOICE_KEY or STVTF_BOT_KEYS/);
  assert.equal(config({ ...env, DISCORD_TOKEN: undefined }).token, null);
  assert.throws(() => config({ ...env, DISCORD_TOKEN: undefined, STVTF_MUMBLE: "0" }), /DISCORD_TOKEN/);
});

test("no hosts is no bot: the key goes nowhere it was not sent", () => {
  assert.throws(() => config({ ...env, STVTF_HOSTS: undefined }), /STVTF_HOSTS/);
});

test("a host is a name, with a port or http:// at most", () => {
  assert.deepEqual(config({ ...env, STVTF_HOSTS: "http://10.0.0.5:8080,stv.example" }).hosts, [
    "http://10.0.0.5:8080",
    "stv.example",
  ]);
  for (const bad of ["stv.example/path", "ftp://stv.example", "user@stv.example", "http://"])
    assert.throws(() => config({ ...env, STVTF_HOSTS: bad }), /STVTF_HOSTS/, bad);
});

test("Mumble is on unless said otherwise", () => {
  assert.equal(config({ ...env, STVTF_MUMBLE: "0" }).mumble, false);
  assert.equal(config({ ...env, STVTF_MUMBLE: "1" }).mumble, true);
});

test("each host has its own key; the one key is for those without", () => {
  const keys = (/** @type {Record<string, string | undefined>} */ over) => [...config({ ...env, ...over }).keys];
  assert.deepEqual(keys({ STVTF_BOT_KEYS: "na.stv.example=n" }), [
    ["https://stv.example", "k"],
    ["https://na.stv.example", "n"],
  ]);
  // As the secrets file makes it: a line or a comma between, and a region whose file is not there yet.
  assert.deepEqual(keys({ STVTF_BOT_KEYS: "stv.example=e=1,\n na.stv.example=", STVTF_VOICE_KEY: "old" }), [
    ["https://stv.example", "e=1"],
    ["https://na.stv.example", "old"],
  ]);
  assert.deepEqual(keys({ STVTF_VOICE_KEY: undefined, STVTF_BOT_KEYS: "stv.example=e na.stv.example=n" }), [
    ["https://stv.example", "e"],
    ["https://na.stv.example", "n"],
  ]);
  assert.deepEqual(
    keys({ STVTF_HOSTS: "http://10.0.0.5:8080", STVTF_VOICE_KEY: "", STVTF_BOT_KEYS: "http://10.0.0.5:8080=lan" }),
    [["http://10.0.0.5:8080", "lan"]],
  );
});

test("a host without a key is no bot, nor a key for a host not named; what is said names no key", () => {
  const thrown = (/** @type {Record<string, string | undefined>} */ over) => {
    try {
      config({ ...env, STVTF_VOICE_KEY: undefined, ...over });
    } catch (e) {
      return /** @type {Error} */ (e).message;
    }
    return "";
  };
  assert.equal(thrown({ STVTF_BOT_KEYS: "stv.example=SECRET" }), "STVTF_BOT_KEYS: no key for na.stv.example");
  for (const bad of ["evil.example=SECRET", "SECRET", "SECRET=stv.example", "=SECRET"])
    assert.equal(
      thrown({ STVTF_BOT_KEYS: `stv.example=SECRET,${bad}` }),
      "STVTF_BOT_KEYS: pair 2 names none of STVTF_HOSTS",
      bad,
    );
});
