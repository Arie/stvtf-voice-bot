import assert from "node:assert/strict";
import { test } from "node:test";
import { MessageFlags } from "discord.js";
import { command } from "../src/discord/commands.mjs";
import { privacyCommand } from "../src/discord/privacy.mjs";
import { Who } from "../src/discord/who.mjs";
import { OptOuts } from "../src/optout.mjs";
import { fetchOf, stand } from "./stand.mjs";

/** A made-up `/stv <sub>` by user 7, with what the bot answered and what it asked of stv.tf. @param {string} sub @param {number} [status] */
function world(sub, status = 204) {
  /** @type {unknown[]} */
  const said = [];
  /** @type {{ url: string; auth: string; body: unknown }[]} */
  const posts = [];
  /** @type {string[]} Whom the bot's sessions were told has changed. */
  const changed = [];
  const fetch = fetchOf(async (url, init) => {
    if (init.method !== "POST") return { ok: true, status: 200, json: async () => ({ steamid: "[U:1:5]" }) };
    posts.push({ url, auth: init.headers.Authorization, body: JSON.parse(init.body) });
    return { ok: status < 300, status };
  });
  const who = new Who({ url: "https://stv.tf/voice/who", key: "k", fetch });
  /** @type {import("discord.js").ChatInputCommandInteraction} */
  const i = stand({
    user: { id: "7" },
    options: { getSubcommand: () => sub },
    reply: async (/** @type {unknown} */ m) => void said.push(m),
    deferReply: async (/** @type {unknown} */ m) => void said.push(m),
    editReply: async (/** @type {unknown} */ m) => void said.push(m),
  });
  const o = {
    hosts: ["stv.tf", "na.stv.tf"],
    keys: new Map([["https://stv.tf", "k"]]),
    sessions: new Map([["g", stand({ changed: (/** @type {string} */ id) => void changed.push(id) })]]),
    optouts: new OptOuts(null),
    whoFor: () => who,
    fetch,
  };
  return { i, o, said, posts, changed, who };
}

test("anyone opts out and back in for themselves; only they see the answer, and stv.tf is told who is there now", async () => {
  const w = world("optout");
  await privacyCommand(w.i, w.o);
  assert.equal(w.o.optouts.has("7"), true);
  assert.deepEqual(w.said, [{ content: "Opted out", flags: MessageFlags.Ephemeral }]);
  const back = world("optin");
  back.o.optouts.add("7");
  await privacyCommand(back.i, back.o);
  assert.equal(back.o.optouts.has("7"), false);
  assert.deepEqual(back.said, [{ content: "Opted in", flags: MessageFlags.Ephemeral }]);
  assert.deepEqual([w.changed, back.changed], [["7"], ["7"]]);
  const full = world("optout");
  full.o.optouts = new OptOuts(null, 0);
  await privacyCommand(full.i, full.o);
  assert.deepEqual(full.said, [{ content: "Failed", flags: MessageFlags.Ephemeral }]);
});

test("unlinking asks the stv.tf that holds the links to forget them, and the bot knows their account no longer", async () => {
  const w = world("unlink");
  assert.equal(await w.who.lookup("7"), "[U:1:5]");
  await privacyCommand(w.i, w.o);
  assert.deepEqual(w.posts, [{ url: "https://stv.tf/voice/forget", auth: "Bearer k", body: { id: "7" } }]);
  assert.deepEqual(w.said, [{ flags: MessageFlags.Ephemeral }, "Unlinked"]);
  assert.equal(w.who.peek("7"), null);
  const down = world("unlink", 500);
  assert.equal(await down.who.lookup("7"), "[U:1:5]");
  await privacyCommand(down.i, down.o);
  assert.equal(down.said.at(-1), "Failed");
  assert.equal(down.who.peek("7"), "[U:1:5]");
});

test("the command has them", () => {
  const subs = command.toJSON().options?.map(o => o.name);
  assert.deepEqual(subs, ["join", "leave", "delay", "link", "unlink", "optout", "optin"]);
});
