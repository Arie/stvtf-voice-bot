import assert from "node:assert/strict";
import { test } from "node:test";
import { config } from "../src/config.mjs";

const env = { DISCORD_TOKEN: "t", STVTF_VOICE_KEY: "k", STVTF_HOSTS: "stv.example,na.stv.example" };

test("the hosts as said; a Mumble server anywhere only when said so", () => {
  assert.deepEqual(config(env), {
    hosts: ["stv.example", "na.stv.example"],
    key: "k",
    token: "t",
    mumble: true,
    anywhere: false,
    state: null,
    mumbleState: null,
    optout: null,
    certs: [],
  });
  assert.equal(config({ ...env, STVTF_MUMBLE_ANYWHERE: "1" }).anywhere, true);
  assert.equal(config({ ...env, STVTF_STATE: "/data/discord.json" }).state, "/data/discord.json");
  assert.equal(config({ ...env, STVTF_MUMBLE_STATE: "/data/mumble.json" }).mumbleState, "/data/mumble.json");
  assert.equal(config({ ...env, STVTF_OPTOUT: "/data/optout.json" }).optout, "/data/optout.json");
});

test("hosts with nothing between their commas are no hosts", () => {
  assert.deepEqual(config({ ...env, STVTF_HOSTS: "localhost:8090, ,stv.tf," }).hosts, ["localhost:8090", "stv.tf"]);
  assert.throws(() => config({ ...env, STVTF_HOSTS: " , " }), /STVTF_HOSTS/);
});

test("no key is no bot; no token is a bot in Mumble only, as at a LAN", () => {
  assert.throws(() => config({ ...env, STVTF_VOICE_KEY: undefined }), /STVTF_VOICE_KEY/);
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
