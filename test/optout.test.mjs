import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { OptOuts } from "../src/optout.mjs";

test("who opted out is kept in a file, read when it starts, until they opt back in", () => {
  const path = join(mkdtempSync(join(tmpdir(), "stvtf-optout-")), "optout.json");
  const optouts = new OptOuts(path);
  assert.equal(optouts.has("7"), false);
  assert.equal(optouts.add("7"), true);
  assert.equal(optouts.add("mumble:cert:abc"), true);
  const again = new OptOuts(path);
  assert.deepEqual([again.has("7"), again.has("mumble:cert:abc"), again.has("8")], [true, true, false]);
  again.remove("7");
  assert.deepEqual(JSON.parse(readFileSync(path, "utf8")), ["mumble:cert:abc"]);
  writeFileSync(path, "not json");
  assert.equal(new OptOuts(path).has("mumble:cert:abc"), false, "a file that does not read keeps none");
});

test("no more are kept than there is room for", () => {
  const optouts = new OptOuts(null, 2);
  assert.deepEqual([optouts.add("1"), optouts.add("2"), optouts.add("3"), optouts.add("1")], [true, true, false, true]);
  optouts.remove("1");
  assert.equal(optouts.add("3"), true);
});
