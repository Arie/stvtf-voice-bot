import assert from "node:assert/strict";
import { test } from "node:test";
import { Requests, wordOf } from "../src/mumble/requests.mjs";
import { OptOuts } from "../src/optout.mjs";

test("a message that is one of the words is a request, as HTML too; anything else is talk", () => {
  for (const m of ["optout", " OptOut ", "!optout", "/optout", "<p>optout</p>", '<span style="x">!optout</span>\n'])
    assert.equal(wordOf(m), "optout", m);
  assert.equal(wordOf("optin"), "optin");
  assert.equal(wordOf("!unlink"), "unlink");
  for (const m of ["", "please optout", "optout now", "!!optout", "opt out", "leave"]) assert.equal(wordOf(m), null, m);
});

test("a channel has no more kept or forgotten than it could have people: its server could ask in any number of names", async () => {
  const optouts = new OptOuts(null);
  let forgotten = 0;
  const requests = new Requests({ optouts, forget: async () => (forgotten++, true) });
  const answers = new Set();
  for (let n = 0; n < 100; n++) {
    /** @type {import("../src/mumble/server-state.mjs").Person} */
    const from = { session: n, name: "x", channel: 5, id: `cert:${n}` };
    answers.add(await requests.take("optout", from, `mumble:cert:${n}`));
    answers.add(await requests.take("unlink", from, `mumble:cert:${n}`));
    assert.equal(from.quiet, true, "not recorded this visit, kept or not");
  }
  assert.deepEqual([...answers].sort(), ["Failed", "Opted out", "Unlinked"]);
  assert.deepEqual([optouts.has("mumble:cert:63"), optouts.has("mumble:cert:64"), forgotten], [true, false, 64]);
});
