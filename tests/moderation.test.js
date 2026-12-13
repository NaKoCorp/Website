import { test } from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  buildPayload,
  dayOf,
  mergeDayKeys,
  readDayKeys,
  validateDayKeys,
  keyFromSecret,
  keyId,
  loadModeration,
  MAX_EXCLUSIONS,
  PUBLIC_KEYS,
  Refusal,
  signFile,
  validateSource,
  verify,
} from "../lib/moderation.js";
import { buildSite } from "./helpers/build.js";

const NOW = 1_797_000_000;

/** A fresh bulletin key, as `barking keys new bulletin` writes it. */
function newKey() {
  const { privateKey } = generateKeyPairSync("ed25519");
  return `barking-bulletin-key:${privateKey.export({ format: "jwk" }).d}\n`;
}

const counters = { lifted: 1, reports: 4, by_category: { illegal: 0, harassment: 3, intimate_images: 0, spam: 1, other: 0 } };
const id = (n) => n.toString(16).padStart(64, "0");
const source = (exclusions, extra = {}) => ({ schema: 1, exclusions, counters, retired_keys: [], ...extra });

function signed(src, secrets, now = NOW) {
  return signFile(buildPayload(validateSource(src), now), secrets.map(keyFromSecret));
}

test("the committed source is valid", async () => {
  validateSource(JSON.parse(await readFile("moderation/exclusions.json", "utf8")));
});

test("the pinned keys are Barking's, by key id", () => {
  assert.deepEqual(
    PUBLIC_KEYS.map((k) => [k.role, keyId(k.public)]),
    [
      ["bulletin", "43d9b95e045eff10"],
      ["reserve", "91f6be137a901075"],
    ],
  );
});

test("the source must be sorted, unique and well formed", () => {
  assert.doesNotThrow(() => validateSource(source([{ id: id(1), since: "2026-12-11" }, { id: id(2), since: "2026-12-12" }])));
  assert.throws(() => validateSource(source([{ id: id(2), since: "2026-12-11" }, { id: id(1), since: "2026-12-11" }])), /not sorted/);
  assert.throws(() => validateSource(source([{ id: id(1), since: "2026-12-11" }, { id: id(1), since: "2026-12-12" }])), /duplicate/);
  assert.throws(() => validateSource(source([{ id: "A" + id(1).slice(1), since: "2026-12-11" }])), /lowercase hex/);
  assert.throws(() => validateSource(source([{ id: id(1), since: "2026-02-30" }])), /YYYY-MM-DD/);
  assert.throws(() => validateSource(source([{ id: id(1), since: "2026-12-11", reason: "spam" }])), /exactly "id" and "since"/);
  assert.throws(() => validateSource(source([], { note: "x" })), /unknown field/);
  assert.throws(() => validateSource(source([], { counters: { ...counters, by_category: { spam: 1 } } })), /by_category/);
  assert.throws(() => validateSource(source([], { retired_keys: ["XYZ"] })), /retired_keys/);
});

test("the source holds at most 8192 exclusions", () => {
  const many = (n) => Array.from({ length: n }, (_, i) => ({ id: id(i + 1), since: "2026-12-11" }));
  assert.doesNotThrow(() => validateSource(source(many(MAX_EXCLUSIONS))));
  assert.throws(() => validateSource(source(many(MAX_EXCLUSIONS + 1))), /more than 8192/);
});

test("a signed bulletin verifies, with the payload Barking reads", () => {
  const secret = newKey();
  const key = keyFromSecret(secret);
  const file = signed(source([{ id: id(7), since: "2026-12-11" }]), [secret]);
  const p = verify(file, { keys: [key.public], now: NOW });
  assert.deepEqual(Object.keys(p), ["schema", "issued_at", "expires_at", "exclusions", "stats", "retired_keys", "admission"]);
  assert.equal(p.expires_at - p.issued_at, 72 * 3600);
  assert.deepEqual(p.stats, { excluded: 1, ...counters });
  assert.equal(p.admission, null);
  assert.equal(JSON.parse(file).signatures[0].keyid, keyId(key.public));
});

test("a bulletin altered by one byte fails", () => {
  const secret = newKey();
  const keys = [keyFromSecret(secret).public];
  const file = JSON.parse(signed(source([{ id: id(7), since: "2026-12-11" }]), [secret]));
  const payload = Buffer.from(file.payload, "base64url");
  payload[payload.indexOf("2026")] ^= 1;
  file.payload = payload.toString("base64url");
  assert.throws(
    () => verify(Buffer.from(JSON.stringify(file)), { keys, now: NOW }),
    (e) => e instanceof Refusal && e.reason === "BadSignature",
  );
});

test("a signature by an unknown key fails", () => {
  const file = signed(source([]), [newKey()]);
  assert.throws(() => verify(file, { keys: [keyFromSecret(newKey()).public], now: NOW }), (e) => e.reason === "UnknownKey");
  // The real pinned keys do not know a test key either.
  assert.throws(() => verify(file, { now: NOW }), (e) => e.reason === "UnknownKey");
});

test("a signature by a retired key fails, retired before or by the bulletin itself", () => {
  const secret = newKey();
  const key = keyFromSecret(secret);
  const keys = [key.public];
  assert.throws(
    () => verify(signed(source([]), [secret]), { keys, retired: [keyId(key.public)], now: NOW }),
    (e) => e.reason === "RetiredKey",
  );
  const selfRetiring = signed(source([], { retired_keys: [keyId(key.public)] }), [secret]);
  assert.throws(() => verify(selfRetiring, { keys, now: NOW }), (e) => e.reason === "RetiredKey");
  // Retired by a bulletin the other trusted key also signs: that one verifies.
  const reserve = newKey();
  const both = signed(source([], { retired_keys: [keyId(key.public)] }), [secret, reserve]);
  assert.doesNotThrow(() => verify(both, { keys: [key.public, keyFromSecret(reserve).public], now: NOW }));
});

test("a future-dated or unsorted bulletin fails", () => {
  const secret = newKey();
  const keys = [keyFromSecret(secret).public];
  assert.throws(() => verify(signed(source([]), [secret], NOW + 7200), { keys, now: NOW }), (e) => e.reason === "FutureDated");
  // Built by hand, past the source check.
  const p = Buffer.from(
    JSON.stringify({
      schema: 1,
      issued_at: NOW,
      expires_at: NOW + 3600,
      exclusions: [
        { id: id(2), since: "2026-12-11" },
        { id: id(1), since: "2026-12-11" },
      ],
      stats: {},
      retired_keys: [],
      admission: null,
    }),
  );
  assert.throws(() => verify(signFile(p, [keyFromSecret(secret)]), { keys, now: NOW }), (e) => e.reason === "Unsorted");
});

// Plan 4.2: the build writes the bulletin only when one is signed, and fails
// when the one it has does not verify.

async function withModeration(files, fn) {
  const dir = await mkdtemp(join(tmpdir(), "nakocorp-moderation-"));
  const saved = { dir: process.env.MODERATION_DIR, key: process.env.MODERATION_BULLETIN_KEY };
  try {
    for (const [name, content] of Object.entries(files)) await writeFile(join(dir, name), content);
    process.env.MODERATION_DIR = dir;
    delete process.env.MODERATION_BULLETIN_KEY;
    await fn(dir);
  } finally {
    if (saved.dir === undefined) delete process.env.MODERATION_DIR;
    else process.env.MODERATION_DIR = saved.dir;
    if (saved.key !== undefined) process.env.MODERATION_BULLETIN_KEY = saved.key;
    await rm(dir, { recursive: true, force: true });
  }
}

test("a build with no signed bulletin and no key writes none, and still shows the page", async () => {
  await withModeration({}, async () => {
    const out = await buildSite();
    try {
      assert.equal(existsSync(join(out, "moderation/bulletin.json")), false);
      const en = await readFile(join(out, "en/moderation/index.html"), "utf8");
      const committed = JSON.parse(await readFile("moderation/exclusions.json", "utf8"));
      assert.ok(en.includes(`Exclusions in force</dt><dd>${committed.exclusions.length}</dd>`));
      assert.ok(en.includes("43d9b95e045eff10"));
      // No dead link when this build has no bulletin.
      assert.ok(!en.includes('href="/moderation/bulletin.json"'));
      assert.ok(en.includes("<code>/moderation/bulletin.json</code>"));
    } finally {
      await rm(out, { recursive: true, force: true });
    }
  });
});

test("a build fails when its bulletin does not verify against the pinned keys", async () => {
  const stray = signed(JSON.parse(await readFile("moderation/exclusions.json", "utf8")), [newKey()]);
  await withModeration({ "bulletin.json": stray }, async () => {
    await assert.rejects(buildSite(), /does not verify against the pinned keys/);
  });
});

test("a signed bulletin that verifies is published byte for byte", async () => {
  const secret = newKey();
  const keys = [keyFromSecret(secret).public];
  const src = JSON.parse(await readFile("moderation/exclusions.json", "utf8"));
  const now = Math.floor(Date.now() / 1000);
  const file = signed(src, [secret], now);
  await withModeration({ "bulletin.json": file }, async (dir) => {
    assert.equal(loadModeration({ dir, keys }).bulletin, file.toString("utf8"));
  });
  // With the key itself instead of a file: signed on the spot.
  await withModeration({}, async (dir) => {
    const loaded = loadModeration({ dir, secret, keys });
    assert.ok(verify(Buffer.from(loaded.bulletin), { keys }));
  });
  // A committed reserve-signed bulletin wins over the deployment's.
  const reserve = signed(src, [secret], now - 60);
  await withModeration({ "bulletin.json": file, "bulletin.reserve.json": reserve }, async (dir) => {
    assert.equal(loadModeration({ dir, keys }).bulletin, reserve.toString("utf8"));
  });
});

// Plan 10.1: the admission section, its day keys from the gate or from the
// bulletin online, and the "open" switch of the source file.

const DAY = dayOf(NOW);
/** A real RSA-2048 modulus for `day`, as `barking gate-keys` prints it. */
function dayKey(day) {
  const { publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  return { day, n: publicKey.export({ format: "jwk" }).n };
}
const gate = {
  id: "A".repeat(52),
  host: "gate.nakocorp.com",
  port: 7700,
  seal: Buffer.alloc(1216, 7).toString("base64url"),
};
const withGate = (open) => source([], { admission: { open, gates: [gate] } });

test("the admission entry is checked: the open switch, at most 4 well-formed gates", () => {
  assert.equal(validateSource(source([])).admission, null);
  assert.deepEqual(validateSource(withGate(true)).admission, { open: true, gates: [gate] });
  const bad = (admission) => () => validateSource(source([], { admission }));
  assert.throws(bad({ open: "yes", gates: [] }), /open is true or false/);
  assert.throws(bad({ open: true }), /exactly "open" and "gates"/);
  assert.throws(bad({ open: true, gates: [gate, gate, gate, gate, gate] }), /at most 4/);
  assert.throws(bad({ open: true, gates: [{ ...gate, host: "127.0.0.1" }] }), /host name/);
  assert.throws(bad({ open: true, gates: [{ ...gate, id: "a".repeat(52) }] }), /node identifier/);
  assert.throws(bad({ open: true, gates: [{ ...gate, seal: "AAAA" }] }), /1216-byte/);
  assert.throws(bad({ open: true, gates: [{ ...gate, port: 0 }] }), /not a port/);
});

test("day keys must be RSA-2048 moduli", () => {
  const k = dayKey(DAY);
  assert.deepEqual(validateDayKeys([k]), [k]);
  assert.throws(() => validateDayKeys([{ day: DAY, n: Buffer.alloc(256, 0x7f).toString("base64url") }]), /RSA-2048/);
  assert.throws(() => validateDayKeys([{ day: DAY, n: Buffer.alloc(128, 0xff).toString("base64url") }]), /RSA-2048/);
  assert.throws(() => validateDayKeys([{ ...k, e: 3 }]), /exactly "day" and "n"/);
});

test("the bulletin carries the section with the open switch and the day keys", () => {
  const secret = newKey();
  const keys = [dayKey(DAY), dayKey(DAY + 1)];
  for (const open of [true, false]) {
    const file = signFile(buildPayload(validateSource(withGate(open)), NOW, keys), [keyFromSecret(secret)]);
    const p = verify(file, { keys: [keyFromSecret(secret).public], now: NOW });
    assert.deepEqual(p.admission, { open, gates: [gate], keys });
  }
  // No admission entry in the source: no section, whatever keys there are.
  assert.equal(JSON.parse(buildPayload(validateSource(source([])), NOW, keys)).admission, null);
});

test("day keys come from the gate first, then the committed file, then the bulletin online", async () => {
  const [g, hand, live, old, far] = [dayKey(DAY), dayKey(DAY), dayKey(DAY + 1), dayKey(DAY - 9), dayKey(DAY + 15)];
  const liveTomorrow = dayKey(DAY + 2);
  // The window: 8 days back, 14 ahead; sorted by day.
  assert.deepEqual(mergeDayKeys([[far, g], [old]], NOW), [g]);
  await withModeration(
    {
      "gate-keys.fetched.json": JSON.stringify({ source: "gate", keys: [g] }),
      "gate-keys.json": JSON.stringify([hand, live]),
    },
    async (dir) => assert.deepEqual(readDayKeys(dir, NOW), [g, live]),
  );
  // The gate did not answer: the bulletin online fills what the committed file lacks.
  await withModeration(
    {
      "gate-keys.fetched.json": JSON.stringify({ source: "bulletin", keys: [live, liveTomorrow] }),
      "gate-keys.json": JSON.stringify([hand]),
    },
    async (dir) => assert.deepEqual(readDayKeys(dir, NOW), [hand, live, liveTomorrow]),
  );
  // Nothing read at all: no key, and a file that does not check fails the build.
  await withModeration({}, async (dir) => assert.deepEqual(readDayKeys(dir, NOW), []));
  await withModeration({ "gate-keys.json": JSON.stringify([{ day: DAY, n: "x" }]) }, async (dir) => {
    assert.throws(() => readDayKeys(dir, NOW), /RSA-2048/);
  });
});

test("a build signs the section with the keys it read", async () => {
  const secret = newKey();
  const keys = [keyFromSecret(secret).public];
  const now = Math.floor(Date.now() / 1000);
  const k = dayKey(dayOf(now));
  const dir = await mkdtemp(join(tmpdir(), "nakocorp-admission-"));
  try {
    await writeFile(join(dir, "exclusions.json"), JSON.stringify(withGate(true)));
    await writeFile(join(dir, "gate-keys.fetched.json"), JSON.stringify({ source: "gate", keys: [k] }));
    const loaded = loadModeration({ sourcePath: join(dir, "exclusions.json"), dir, secret, keys, now });
    const p = verify(Buffer.from(loaded.bulletin), { keys, now });
    assert.deepEqual(p.admission, { open: true, gates: [gate], keys: [k] });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
