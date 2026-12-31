import assert from "node:assert/strict";
import { test } from "node:test";
import { addressOf, isPublic } from "../src/mumble/address.mjs";
import { Own } from "../src/mumble/own.mjs";
import { lookupOf } from "./fake-mumble.mjs";
import { stand } from "./stand.mjs";

test("only servers out on the internet are joined", () => {
  for (const ip of ["93.184.216.34", "2606:2800:220:1:248:1893:25c8:1946"]) assert.equal(isPublic(ip), true, ip);
  for (const ip of [
    "127.0.0.1",
    "10.1.2.3",
    "192.168.1.12",
    "172.16.0.1",
    "169.254.1.1",
    "100.64.0.1",
    "0.0.0.0",
    "::1",
    "fe80::1",
    "fd00::1",
    "::ffff:10.0.0.1",
  ])
    assert.equal(isPublic(ip), false, ip);
});

test("nor any range that leads back in: benchmarking, IETF, NAT64, 6to4, IPv4 in IPv6 however written", () => {
  for (const ip of [
    "198.18.0.1",
    "198.19.255.1",
    "192.0.0.8",
    "64:ff9b::a00:1",
    "64:ff9b::808:808",
    "2002:a00:1::1",
    "::ffff:a00:1",
    "::ffff:127.0.0.1",
    "0:0:0:0:0:ffff:7f00:1",
    "::127.0.0.1",
    "::",
  ])
    assert.equal(isPublic(ip), false, ip);
  for (const ip of ["198.20.0.1", "192.0.1.1", "::ffff:8.8.8.8", "2001:4860:4860::8888"])
    assert.equal(isPublic(ip), true, ip);
});

test("a server is joined at an address checked, every one of its addresses public", async () => {
  assert.equal(
    await addressOf("mumble.example", { lookup: lookupOf(["93.184.216.34", "2606:2800:220:1::1"]) }),
    "93.184.216.34",
  );
  await assert.rejects(
    addressOf("mumble.example", { lookup: lookupOf(["93.184.216.34", "10.0.0.1"]) }),
    /private address/,
  );
  await assert.rejects(addressOf("mumble.example", { lookup: lookupOf(["::1", "93.184.216.34"]) }), /private address/);
  await assert.rejects(addressOf("mumble.example", { lookup: lookupOf([]) }), /no address/);
  assert.equal(
    await addressOf("mumble.example", { lookup: lookupOf(["10.0.0.1"]), anywhere: true }),
    "10.0.0.1",
    "when said so, for trying out",
  );
});

/** This machine as made up: one interface inside, and public names. @param {Record<string, string[]>} names @param {{ t: number }} [c] */
const ownOf = (names, c = { t: 0 }) =>
  new Own(Object.keys(names), {
    interfaces: () => ({ eth0: stand([{ address: "172.17.0.2" }, { address: "fe80::42:acff:fe11:2%eth0" }]) }),
    lookup: async host => {
      if (!names[host]) throw Object.assign(new Error(`getaddrinfo ENOTFOUND ${host}`), { code: "ENOTFOUND" });
      return names[host].map(address => ({ address }));
    },
    now: () => c.t,
  });

test("no server is joined on the bot's own machine, by its public name or any other", async () => {
  const own = ownOf({ "bot.example": ["203.0.113.9", "2001:db8::9"] });
  for (const ip of ["203.0.113.9", "2001:db8::9", "2001:db8:0:0:0:0:0:9", "172.17.0.2", "fe80::42:acff:fe11:2"])
    assert.equal(await own.has(ip), true, ip);
  assert.equal(await own.has("93.184.216.34"), false);
  await assert.rejects(addressOf("alias.example", { lookup: lookupOf(["203.0.113.9"]), own }), /own address/);
  await assert.rejects(
    addressOf("both.example", { lookup: lookupOf(["93.184.216.34", "2001:db8::9"]), own }),
    /own address/,
  );
  assert.equal(await addressOf("mumble.example", { lookup: lookupOf(["93.184.216.34"]), own }), "93.184.216.34");
  assert.equal(
    await addressOf("alias.example", { lookup: lookupOf(["203.0.113.9"]), own, anywhere: true }),
    "203.0.113.9",
    "when said so, for trying out",
  );
});

test("its own name is looked up again in time; while that fails, what was known stands", async () => {
  const c = { t: 0 };
  /** @type {Record<string, string[]>} */
  const names = { "bot.example": ["203.0.113.9"] };
  const own = ownOf(names, c);
  assert.equal(await own.has("203.0.113.9"), true);
  names["bot.example"] = ["203.0.113.10"];
  c.t = 200_000;
  assert.equal(await own.has("203.0.113.10"), false, "kept for 5 minutes");
  c.t = 400_000;
  assert.deepEqual([await own.has("203.0.113.10"), await own.has("203.0.113.9")], [true, false]);
  delete names["bot.example"];
  c.t = 800_000;
  assert.equal(await own.has("203.0.113.10"), true);
  // Never known: nothing is joined, and the name is not said.
  const unknown = ownOf({});
  unknown.hosts = ["bot.example"];
  await assert.rejects(addressOf("mumble.example", { lookup: lookupOf(["93.184.216.34"]), own: unknown }), e => {
    assert.equal(/** @type {Error} */ (e).message, "cannot check address");
    return true;
  });
});
