import assert from "node:assert/strict";
import { test } from "node:test";
import { start } from "../src/start.mjs";

/** @param {Partial<import("../src/config.mjs").Settings>} over */
function started(over) {
  /** @type {string[]} */
  const did = [];
  const part = (/** @type {string} */ name) => () => (
    did.push(name),
    { stop: async (/** @type {string} */ why) => void did.push(`${name} stopped: ${why}`) }
  );
  const bot = start(
    {
      hosts: ["stv.example"],
      keys: new Map([["https://stv.example", "k"]]),
      token: "t",
      mumble: true,
      anywhere: false,
      ownHosts: [],
      state: null,
      mumbleState: null,
      certs: [],
      ...over,
    },
    { discord: part("discord"), mumble: part("mumble") },
    () => {},
  );
  return { did, bot };
}

test("it is in Discord and in Mumble, and stopping stops both", async () => {
  const { did, bot } = started({});
  assert.deepEqual(did.sort(), ["discord", "mumble"]);
  await bot.stop("restarting");
  assert.deepEqual(did.slice(2).sort(), ["discord stopped: restarting", "mumble stopped: restarting"]);
});

test("with Mumble off it is in Discord only: a second bot for a server's second channel", async () => {
  const { did, bot } = started({ mumble: false });
  assert.deepEqual(did, ["discord"]);
  await bot.stop("restarting");
});

test("without a token it is in Mumble only, and never signs in to Discord", async () => {
  const { did, bot } = started({ token: null });
  assert.deepEqual(did, ["mumble"]);
  await bot.stop("restarting");
  assert.deepEqual(did, ["mumble", "mumble stopped: restarting"]);
});
