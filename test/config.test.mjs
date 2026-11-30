import assert from "node:assert/strict";
import { test } from "node:test";
import { config } from "../src/config.mjs";

const env = { DISCORD_TOKEN: "t", STVTF_VOICE_KEY: "k", STVTF_HOSTS: "stv.example,na.stv.example" };

test("the hosts as said; a Mumble server anywhere only when said so", () => {
  assert.deepEqual(config(env), {
    hosts: ["stv.example", "na.stv.example"],
    key: "k",
    token: "t",
    anywhere: false,
    state: null,
    certs: [],
  });
  assert.equal(config({ ...env, STVTF_MUMBLE_ANYWHERE: "1" }).anywhere, true);
  assert.equal(config({ ...env, STVTF_STATE: "/data/discord.json" }).state, "/data/discord.json");
});

test("hosts with nothing between their commas are no hosts", () => {
  assert.deepEqual(config({ ...env, STVTF_HOSTS: "localhost:8090, ,stv.tf," }).hosts, ["localhost:8090", "stv.tf"]);
  assert.throws(() => config({ ...env, STVTF_HOSTS: " , " }), /STVTF_HOSTS/);
});

test("no token or key is no bot", () => {
  assert.throws(() => config({ ...env, STVTF_VOICE_KEY: undefined }), /STVTF_VOICE_KEY/);
  assert.throws(() => config({ ...env, DISCORD_TOKEN: undefined }), /DISCORD_TOKEN/);
});

test("no hosts is no bot: the key goes nowhere it was not sent", () => {
  assert.throws(() => config({ ...env, STVTF_HOSTS: undefined }), /STVTF_HOSTS/);
});
