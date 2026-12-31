import assert from "node:assert/strict";
import { test } from "node:test";
import { homeOf, keyFor, matchOf, originOf } from "../src/stvtf/match.mjs";

const hosts = ["stv.tf", "na.stv.tf"];

test("a match or room link on a known stv.tf names where voice goes", () => {
  assert.deepEqual(matchOf("https://stv.tf/w/938502c33a83e5e5b9112d801cf6dd8f/", hosts), {
    voice: "https://stv.tf/w/938502c33a83e5e5b9112d801cf6dd8f/voice",
    whoUrl: "https://stv.tf/voice/who",
    page: "https://stv.tf/w/938502c33a83e5e5b9112d801cf6dd8f/",
    invite: null,
  });
  const room = matchOf("https://na.stv.tf/r/2a691c2acaaf7c67dc3a3d48b0d2b66b/?t=12:00", hosts);
  assert.equal(room?.voice, "https://na.stv.tf/r/2a691c2acaaf7c67dc3a3d48b0d2b66b/voice");
  assert.equal(
    matchOf("na.stv.tf/w/abc123/overlay", hosts)?.page,
    "https://na.stv.tf/w/abc123/",
    "without https, with more after",
  );
});

test("the key never goes anywhere else", () => {
  for (const link of [
    "https://evil.example/w/abc/",
    "https://stv.tf.evil.example/w/abc/",
    "https://stv.tf/x/abc/",
    "not a link",
    "",
  ])
    assert.equal(matchOf(link, hosts), null, link);
  assert.equal(matchOf("http://stv.tf/w/abc/", hosts), null, "not without TLS");
  assert.equal(
    matchOf("http://localhost:8090/w/abc/", ["localhost:8090"])?.voice,
    "http://localhost:8090/w/abc/voice",
    "but a local one, for testing",
  );
});

test("who someone is, is asked of the first host, whichever region the match is on", () => {
  assert.equal(homeOf(["stv.tf", "na.stv.tf"]), "https://stv.tf");
  assert.equal(homeOf(["localhost:8090", "stv.tf"]), "http://localhost:8090");
  assert.equal(matchOf("na.stv.tf/w/abc/", ["stv.tf", "na.stv.tf"])?.whoUrl, "https://stv.tf/voice/who");
});

test("a local link without http is plain http: a local stv.tf has no https", () => {
  assert.equal(matchOf("localhost:8090/w/abc/", ["localhost:8090"])?.voice, "http://localhost:8090/w/abc/voice");
  assert.equal(matchOf("stv.tf/w/abc/", ["stv.tf"])?.voice, "https://stv.tf/w/abc/voice");
});

test("the link carries the match's invite, without which there is no joining", () => {
  const m = matchOf("https://stv.tf/w/abc/?voice=0123456789abcdef", ["stv.tf"]);
  assert.equal(m?.invite, "0123456789abcdef");
  assert.equal(m?.voice, "https://stv.tf/w/abc/voice");
  assert.equal(matchOf("https://stv.tf/r/abc/?t=1&voice=0123456789abcdef", ["stv.tf"])?.invite, "0123456789abcdef");
  assert.equal(matchOf("https://stv.tf/w/abc/", ["stv.tf"])?.invite, null, "a plain page link has none");
  assert.equal(matchOf("https://stv.tf/w/abc/?voice=not%20hex", ["stv.tf"])?.invite, null);
});

test("a host named with http:// is talked to in plain http: a stv.tf at a LAN", () => {
  const lan = ["http://192.168.1.10:8080", "stv.tf"];
  assert.equal(originOf(lan[0]), "http://192.168.1.10:8080");
  assert.equal(matchOf("http://192.168.1.10:8080/w/abc/", lan)?.voice, "http://192.168.1.10:8080/w/abc/voice");
  assert.equal(matchOf("192.168.1.10:8080/r/abc/", lan)?.voice, "http://192.168.1.10:8080/r/abc/voice");
  assert.equal(matchOf("stv.tf/w/abc/", lan)?.whoUrl, "http://192.168.1.10:8080/voice/who");
  assert.equal(matchOf("http://stv.tf/w/abc/", lan), null, "the others stay https only");
  assert.equal(matchOf("http://192.168.1.10:8080/w/abc/", ["192.168.1.10:8080"]), null, "not unless named so");
  assert.equal(matchOf("https://lan.example/w/abc/", ["https://lan.example/"])?.page, "https://lan.example/w/abc/");
});

test("a host is sent its own key, and one without a key nothing", () => {
  const keys = new Map([
    ["https://stv.tf", "eu"],
    ["https://na.stv.tf", "na"],
  ]);
  assert.equal(keyFor(keys, "https://na.stv.tf/w/abc/voice"), "na");
  assert.equal(keyFor(keys, "https://stv.tf/voice/who"), "eu");
  assert.throws(() => keyFor(keys, "https://au.stv.tf/w/abc/"), /no key for au\.stv\.tf/);
  assert.throws(() => keyFor(keys, "http://stv.tf/w/abc/"), /no key/, "nor over plain http");
});
