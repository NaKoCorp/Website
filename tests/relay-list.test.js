import { test } from "node:test";
import assert from "node:assert/strict";
import { createPublicKey, verify } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { buildSite } from "./helpers/build.js";
import { siteManifest } from "../lib/deploy-check.js";

// The relay list key of NakoCorp: its public half.
const KEY = "5e8660834bdaaf544f61bde21fe207a6a4aba58944e0b05fc5010e8d6943fbb2"; // public, gitleaks:allow
const KEY_ID = "2dcec682b77b38f3";
const DAY = 86_400;

const source = () => readFile("relays/list.json");
const payloadOf = (file) => Buffer.from(file.payload, "base64url");

const signedBy = (file, payload) => {
  const spki = Buffer.concat([Buffer.from("302a300506032b6570032100", "hex"), Buffer.from(KEY, "hex")]);
  const key = createPublicKey({ key: spki, format: "der", type: "spki" });
  const message = Buffer.concat([Buffer.from("barking/v0/relay-list"), payload]);
  return verify(null, message, key, Buffer.from(file.sig, "base64url"));
};

test("the relay list is signed with NakoCorp's relay list key", async () => {
  const file = JSON.parse(await source());
  assert.equal(file.keyid, KEY_ID);
  const payload = payloadOf(file);
  assert.ok(signedBy(file, payload), "the signature does not verify");
  payload[payload.length - 2] ^= 1;
  assert.ok(!signedBy(file, payload), "a changed list still verifies");
});

// The end date is left alone: an expired list must not block a deployment.
// Barking's weekly check warns 30 days before.
test("the relay list keeps the bounds a Barking client accepts", async () => {
  const bytes = await source();
  assert.ok(bytes.length <= 16 * 1024);
  const list = JSON.parse(payloadOf(JSON.parse(bytes)));
  assert.equal(list.schema, 1);
  assert.ok(Number.isInteger(list.seq) && list.seq >= 1);
  assert.ok(list.expires_at > list.issued_at && list.expires_at - list.issued_at <= 90 * DAY);
  assert.ok(list.relays.length >= 1 && list.relays.length <= 32);
  assert.equal(new Set(list.relays).size, list.relays.length);
  for (const relay of list.relays) assert.match(relay, /^[A-Z2-7]{52}@\S+:\d+$/);
});

test("the site serves the relay list as signed, and the deploy check covers it", async () => {
  const site = await buildSite();
  assert.deepEqual(await readFile(join(site, "relays/list.json")), await source());
  assert.ok(siteManifest(site).some((f) => f.path === "relays/list.json"), "not in the manifest");
});
