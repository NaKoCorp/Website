// The moderation bulletin (Barking anti-abuse spec §6.2–6.4): the list of
// excluded identities that the Barking app and relays apply, signed with
// Ed25519 and published at /moderation/bulletin.json.
//
// The source is moderation/exclusions.json, versioned: excluding or lifting
// is a pull request on that file. This module validates it, builds the
// signed payload, signs it and verifies a bulletin exactly as Barking does
// (crates/barking-packet/src/bulletin.rs): same file, same signed bytes,
// same refusals. Node built-ins only: the signing job runs it without npm ci.

import { createHash, createPrivateKey, createPublicKey, sign as edSign, verify as edVerify } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

export const SCHEMA = 1;
/** Signature domain of a bulletin payload. */
export const SIG_CONTEXT = Buffer.from("barking/v0/moderation-bulletin");
/** Most exclusions a bulletin holds. */
export const MAX_EXCLUSIONS = 8192;
/** Largest bulletin file Barking accepts. */
export const MAX_BYTES = 1 << 21;
/** How far in the future an issued_at may lie (clock skew). */
export const MAX_FUTURE_SECS = 3600;
/** Validity of a bulletin: 72 h, the longest Barking accepts. */
export const VALIDITY_SECS = 72 * 3600;
/** Report reasons, as the Barking app names them. */
export const CATEGORIES = ["illegal", "harassment", "intimate_images", "spam", "other"];
/** Prefix of the bulletin key's private file (barking keys new bulletin). */
export const SECRET_PREFIX = "barking-bulletin-key:";

// The admission section (anti-abuse spec §8.5), as Barking's
// `admission::Section::parse` takes it: a malformed section makes every node
// read "no key", that is open, so the site refuses to sign one.
/** Most gates a bulletin lists. */
export const MAX_GATES = 4;
/** Day keys kept before today: a node checks a copy's token up to 8 days old. */
export const KEYS_PAST_DAYS = 8;
/** Day keys published ahead of today: the gate creates 14. */
export const KEYS_AHEAD_DAYS = 14;
/** Bytes of a gate's hybrid seal key (X25519 and ML-KEM-768). */
export const GATE_SEAL_BYTES = 1216;
/** Bytes of an RSA-2048 modulus. */
export const MODULUS_BYTES = 256;
const NODE_ID = /^[A-Z2-7]{52}$/;
const HOST = /^(?=.{1,253}$)[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*$/;

/**
 * The public keys Barking pins (PINNED_KEYS), from the key ceremony: the
 * bulletin key, then the reserve key. Published with their key ids in
 * Barking's docs/en/security/.
 */
export const PUBLIC_KEYS = [
  { role: "bulletin", public: "a7fdf7d1be6d66c08417120d8da081f06f6281d4cf9a08a32c48bb7a48aa6cfe" },
  { role: "reserve", public: "7fefc93e248d3d38fa459915a18f0da92eae2afaaf6bf8c556e7c42a04c6d897" },
];

const HEX64 = /^[0-9a-f]{64}$/;
const HEX16 = /^[0-9a-f]{16}$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
// DER wrappers of a raw Ed25519 key: PKCS#8 for the seed, SPKI for the public key.
const PKCS8_PREFIX = Buffer.from("302e020100300506032b657004220420", "hex");
const SPKI_PREFIX = Buffer.from("302a300506032b6570032100", "hex");

const isCount = (v) => Number.isSafeInteger(v) && v >= 0;

/** A refusal, with the same reasons as Barking's `Refusal`. */
export class Refusal extends Error {
  constructor(reason) {
    super(`bulletin refused: ${reason}`);
    this.reason = reason;
  }
}

/** Key id: the first 8 bytes of SHA-256 of the 32-byte public key, in hex. */
export function keyId(publicHex) {
  return createHash("sha256").update(Buffer.from(publicHex, "hex")).digest("hex").slice(0, 16);
}

/** A real calendar day, YYYY-MM-DD. */
export function isDay(s) {
  if (typeof s !== "string" || !DAY.test(s)) return false;
  const [y, m, d] = s.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
}

/**
 * The source file as the site may sign it; throws an Error naming what is
 * wrong. Nothing is repaired: an unsorted or duplicated list fails the
 * build, so a pull request shows the mistake instead of publishing a guess.
 */
export function validateSource(raw) {
  const fail = (why) => {
    throw new Error(`moderation/exclusions.json: ${why}`);
  };
  if (!raw || typeof raw !== "object" || raw.schema !== SCHEMA) fail(`schema must be ${SCHEMA}`);
  const known = new Set(["schema", "exclusions", "counters", "retired_keys", "admission"]);
  for (const k of Object.keys(raw)) if (!known.has(k)) fail(`unknown field "${k}"`);
  if (!Array.isArray(raw.exclusions)) fail("exclusions must be a list");
  if (raw.exclusions.length > MAX_EXCLUSIONS) fail(`more than ${MAX_EXCLUSIONS} exclusions`);
  raw.exclusions.forEach((e, i) => {
    if (!e || typeof e !== "object" || Object.keys(e).sort().join() !== "id,since") {
      fail(`exclusion ${i}: exactly "id" and "since"`);
    }
    if (!HEX64.test(e.id)) fail(`exclusion ${i}: id is not 64 lowercase hex characters`);
    if (!isDay(e.since)) fail(`exclusion ${i}: since is not a YYYY-MM-DD day`);
    if (i > 0 && raw.exclusions[i - 1].id >= e.id) fail(`exclusion ${i}: not sorted by id, or a duplicate`);
  });
  const c = raw.counters;
  if (!c || typeof c !== "object" || !isCount(c.lifted) || !isCount(c.reports)) {
    fail("counters needs lifted and reports, whole numbers");
  }
  const cats = c.by_category;
  if (!cats || typeof cats !== "object" || Object.keys(cats).sort().join() !== [...CATEGORIES].sort().join()) {
    fail(`counters.by_category needs exactly ${CATEGORIES.join(", ")}`);
  }
  for (const k of CATEGORIES) if (!isCount(cats[k])) fail(`counters.by_category.${k} is not a whole number`);
  const retired = raw.retired_keys ?? [];
  if (!Array.isArray(retired) || retired.some((k) => !HEX16.test(k))) fail("retired_keys holds 16-hex key ids");
  let admission = null;
  if (raw.admission !== undefined && raw.admission !== null) {
    try {
      admission = validateAdmission(raw.admission);
    } catch (error) {
      fail(error.message);
    }
  }
  return {
    schema: SCHEMA,
    exclusions: raw.exclusions.map((e) => ({ id: e.id, since: e.since })),
    counters: {
      lifted: c.lifted,
      reports: c.reports,
      by_category: Object.fromEntries(CATEGORIES.map((k) => [k, cats[k]])),
    },
    retired_keys: [...retired],
    admission,
  };
}

/**
 * The source's `admission` entry: the signed opening and the gates, each
 * `{ id, host, port, seal }` as `barking-gate public` prints it. The day
 * keys are not in the source: the build reads them (scripts/gate-keys.js).
 */
export function validateAdmission(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error("admission must be an object");
  if (Object.keys(raw).sort().join() !== "gates,open") throw new Error('admission needs exactly "open" and "gates"');
  if (typeof raw.open !== "boolean") throw new Error("admission.open is true or false");
  if (!Array.isArray(raw.gates) || raw.gates.length > MAX_GATES) throw new Error(`admission.gates holds at most ${MAX_GATES} gates`);
  const gates = raw.gates.map((g, i) => {
    if (!g || typeof g !== "object" || Object.keys(g).sort().join() !== "host,id,port,seal") {
      throw new Error(`gate ${i}: exactly "id", "host", "port" and "seal"`);
    }
    if (typeof g.id !== "string" || !NODE_ID.test(g.id)) throw new Error(`gate ${i}: id is not a node identifier`);
    if (typeof g.host !== "string" || !HOST.test(g.host) || /^[\d.]+$/.test(g.host)) throw new Error(`gate ${i}: host is not a host name`);
    if (!Number.isInteger(g.port) || g.port < 1 || g.port > 65535) throw new Error(`gate ${i}: port is not a port`);
    const seal = strictBase64url(g.seal);
    if (!seal || seal.length !== GATE_SEAL_BYTES) throw new Error(`gate ${i}: seal is not a ${GATE_SEAL_BYTES}-byte base64url key`);
    return { id: g.id, host: g.host, port: g.port, seal: g.seal };
  });
  return { open: raw.open, gates };
}

/** The UTC day number of `now` (seconds), as Barking counts days. */
export const dayOf = (now) => Math.floor(now / 86400);

/**
 * A list of day keys `[{ day, n }]` checked one by one: `n` an RSA-2048
 * modulus in base64url (top bit set, odd). Throws on the first bad one.
 */
export function validateDayKeys(raw, what = "day keys") {
  if (!Array.isArray(raw)) throw new Error(`${what}: not a list`);
  return raw.map((k, i) => {
    if (!k || typeof k !== "object" || Object.keys(k).sort().join() !== "day,n") throw new Error(`${what} ${i}: exactly "day" and "n"`);
    if (!Number.isSafeInteger(k.day) || k.day < 0 || k.day > 0xffffffff) throw new Error(`${what} ${i}: day is not a day number`);
    const n = strictBase64url(k.n);
    if (!n || n.length !== MODULUS_BYTES || (n[0] & 0x80) === 0 || (n[MODULUS_BYTES - 1] & 1) === 0) {
      throw new Error(`${what} ${i}: n is not an RSA-2048 modulus`);
    }
    return { day: k.day, n: k.n };
  });
}

/**
 * The day keys to publish at `now`: from `sources`, lists in order of
 * precedence (a day takes its key from the first list that has it), those
 * of the 8 days before today to 14 days after, sorted by day.
 */
export function mergeDayKeys(sources, now) {
  const today = dayOf(now);
  const byDay = new Map();
  for (const list of sources) {
    for (const k of list) {
      if (k.day < today - KEYS_PAST_DAYS || k.day > today + KEYS_AHEAD_DAYS) continue;
      if (!byDay.has(k.day)) byDay.set(k.day, k);
    }
  }
  return [...byDay.values()].sort((a, b) => a.day - b.day);
}

/** Day keys read from the gate in this build (scripts/gate-keys.js). */
export const FETCHED_KEYS = "gate-keys.fetched.json";
/** Day keys fetched by hand with `barking gate-keys`, committed. */
export const COMMITTED_KEYS = "gate-keys.json";

/**
 * The day keys to publish at `now`, from the files of `dir`:
 *   1. gate-keys.fetched.json with `source: "gate"`: read from the gate by
 *      this build's `barking gate-keys`;
 *   2. gate-keys.json, committed: fetched by hand the same way, for when no
 *      released command line speaks to the gate yet;
 *   3. gate-keys.fetched.json with `source: "bulletin"`: the keys of the
 *      bulletin online, when the gate did not answer.
 * A file that does not check throws: the build fails rather than publish a
 * section the nodes would read as open.
 */
export function readDayKeys(dir, now) {
  const read = (name) => {
    const path = join(dir, name);
    return existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : null;
  };
  const fetched = read(FETCHED_KEYS);
  let fromGate = [];
  let fromBulletin = [];
  if (fetched) {
    if (!fetched || !["gate", "bulletin", "none"].includes(fetched.source)) throw new Error(`${FETCHED_KEYS}: unknown source`);
    const keys = validateDayKeys(fetched.keys, FETCHED_KEYS);
    if (fetched.source === "gate") fromGate = keys;
    if (fetched.source === "bulletin") fromBulletin = keys;
  }
  const committed = read(COMMITTED_KEYS);
  const fromHand = committed ? validateDayKeys(committed, COMMITTED_KEYS) : [];
  return mergeDayKeys([fromGate, fromHand, fromBulletin], now);
}

/** The aggregate figures of a validated source (spec §6.3 `stats`). */
export function stats(source) {
  return {
    excluded: source.exclusions.length,
    lifted: source.counters.lifted,
    reports: source.counters.reports,
    by_category: source.counters.by_category,
  };
}

/**
 * The exact bytes to sign, at `now` (seconds). `keys` are the gate's day
 * keys (mergeDayKeys); the section is written only when the source has an
 * `admission` entry.
 */
export function buildPayload(source, now, keys = []) {
  const admission = source.admission
    ? { open: source.admission.open, gates: source.admission.gates, keys: validateDayKeys(keys) }
    : null;
  return Buffer.from(
    JSON.stringify({
      schema: SCHEMA,
      issued_at: now,
      expires_at: now + VALIDITY_SECS,
      exclusions: source.exclusions,
      stats: stats(source),
      retired_keys: source.retired_keys,
      admission,
    }),
  );
}

/** The signing key in a private key file's text (its single line). */
export function keyFromSecret(text) {
  const line = String(text ?? "").trim();
  if (!line.startsWith(SECRET_PREFIX)) throw new Error("not a bulletin key file (barking-bulletin-key:…)");
  const b64 = line.slice(SECRET_PREFIX.length);
  const seed = Buffer.from(b64, "base64url");
  if (seed.length !== 32 || seed.toString("base64url") !== b64) {
    throw new Error("bulletin key: not a 32-byte base64url seed");
  }
  const key = createPrivateKey({ key: Buffer.concat([PKCS8_PREFIX, seed]), format: "der", type: "pkcs8" });
  const pub = Buffer.from(createPublicKey(key).export({ format: "jwk" }).x, "base64url").toString("hex");
  return { key, public: pub };
}

/** The bulletin file of `payload` signed by each of `keys` (from keyFromSecret). */
export function signFile(payload, keys) {
  return Buffer.from(
    JSON.stringify({
      payload: payload.toString("base64url"),
      signatures: keys.map((k) => ({
        keyid: keyId(k.public),
        sig: edSign(null, Buffer.concat([SIG_CONTEXT, payload]), k.key).toString("base64url"),
      })),
    }),
  );
}

function strictBase64url(s) {
  if (typeof s !== "string") return null;
  const b = Buffer.from(s, "base64url");
  return b.toString("base64url") === s ? b : null;
}

function publicKey(hex) {
  return createPublicKey({ key: Buffer.concat([SPKI_PREFIX, Buffer.from(hex, "hex")]), format: "der", type: "spki" });
}

/**
 * Checks bulletin file `bytes` as Barking does and returns its payload, or
 * throws a Refusal. `keys` are trusted public keys (hex), `retired` key ids
 * already seen retired. Signatures by unknown keys are skipped.
 */
export function verify(
  bytes,
  { keys = PUBLIC_KEYS.map((k) => k.public), retired = [], now = Math.floor(Date.now() / 1000) } = {},
) {
  if (bytes.length > MAX_BYTES) throw new Refusal("TooLarge");
  let file;
  try {
    file = JSON.parse(bytes.toString("utf8"));
  } catch {
    throw new Refusal("Malformed");
  }
  if (!file || typeof file.payload !== "string" || !Array.isArray(file.signatures)) throw new Refusal("Malformed");
  const payload = strictBase64url(file.payload);
  if (!payload) throw new Refusal("Malformed");
  let p;
  try {
    p = JSON.parse(payload.toString("utf8"));
  } catch {
    throw new Refusal("Malformed");
  }
  if (!p || typeof p !== "object" || Array.isArray(p)) throw new Refusal("Malformed");
  const allowed = new Set(["schema", "issued_at", "expires_at", "exclusions", "stats", "retired_keys", "admission"]);
  if (Object.keys(p).some((k) => !allowed.has(k))) throw new Refusal("Malformed");
  if (!Number.isSafeInteger(p.schema) || p.schema < 0) throw new Refusal("Malformed");
  if (p.schema !== SCHEMA) throw new Refusal("Schema");
  const retiredHere = p.retired_keys ?? [];
  if (!Array.isArray(retiredHere) || retiredHere.some((k) => !HEX16.test(k))) throw new Refusal("Malformed");

  let outcome = "UnknownKey";
  let signed = false;
  for (const s of file.signatures) {
    if (!s || !HEX16.test(s.keyid)) throw new Refusal("Malformed");
    const key = keys.find((k) => keyId(k) === s.keyid);
    if (!key) continue;
    if (retired.includes(s.keyid) || retiredHere.includes(s.keyid)) {
      if (outcome === "UnknownKey") outcome = "RetiredKey";
      continue;
    }
    const sig = strictBase64url(s.sig);
    if (sig && sig.length === 64 && edVerify(null, Buffer.concat([SIG_CONTEXT, payload]), publicKey(key), sig)) {
      signed = true;
      break;
    }
    outcome = "BadSignature";
  }
  if (!signed) throw new Refusal(outcome);

  const n = (v) => Number.isSafeInteger(v) && v >= 0;
  if (!n(p.issued_at) || !n(p.expires_at) || !Array.isArray(p.exclusions)) throw new Refusal("Malformed");
  if (p.expires_at <= p.issued_at || p.expires_at - p.issued_at > VALIDITY_SECS) throw new Refusal("Malformed");
  if (p.issued_at > now + MAX_FUTURE_SECS) throw new Refusal("FutureDated");
  if (p.exclusions.length > MAX_EXCLUSIONS) throw new Refusal("TooMany");
  for (const e of p.exclusions) {
    if (!e || Object.keys(e).sort().join() !== "id,since" || !HEX64.test(e.id) || typeof e.since !== "string" || !DAY.test(e.since)) {
      throw new Refusal("Malformed");
    }
  }
  for (let i = 1; i < p.exclusions.length; i++) {
    if (p.exclusions[i - 1].id >= p.exclusions[i].id) throw new Refusal("Unsorted");
  }
  return p;
}

/**
 * What the site publishes (src/_data/moderation.js): the source's figures,
 * the pinned keys, and the signed bulletin if there is one. The signed file
 * comes, in order of precedence, from:
 *   1. <dir>/bulletin.reserve.json, committed: signed by hand with the
 *      reserve key, it retires a compromised bulletin key;
 *   2. <dir>/bulletin.json, written by the Pages workflow's `sign` job
 *      (scripts/sign-bulletin.js) and handed to the build;
 *   3. `secret`, a bulletin key (MODERATION_BULLETIN_KEY): signed here.
 * Whichever it is must verify against `keys`, or this throws and the build
 * fails: nothing unverifiable is published. A malformed source throws too.
 */
export function loadModeration({
  sourcePath = process.env.MODERATION_SOURCE || "moderation/exclusions.json",
  dir = process.env.MODERATION_DIR || "moderation",
  secret = process.env.MODERATION_BULLETIN_KEY,
  keys = PUBLIC_KEYS.map((k) => k.public),
  now = Math.floor(Date.now() / 1000),
} = {}) {
  const source = validateSource(JSON.parse(readFileSync(sourcePath, "utf8")));
  let bytes = null;
  for (const name of ["bulletin.reserve.json", "bulletin.json"]) {
    const path = join(dir, name);
    if (existsSync(path)) {
      bytes = readFileSync(path);
      break;
    }
  }
  if (!bytes && secret) bytes = signFile(buildPayload(source, now, readDayKeys(dir, now)), [keyFromSecret(secret)]);
  let issuedAt = null;
  if (bytes) {
    try {
      issuedAt = verify(bytes, { keys, now }).issued_at;
    } catch (error) {
      throw new Error(`moderation bulletin does not verify against the pinned keys: ${error.message}`);
    }
  }
  return {
    stats: stats(source),
    // The admission switch and the number of gates, for the page.
    admission: source.admission ? { open: source.admission.open, gates: source.admission.gates.length } : null,
    keys: PUBLIC_KEYS.map((k) => ({ ...k, keyid: keyId(k.public) })),
    bulletin: bytes ? bytes.toString("utf8") : null,
    issuedAt,
  };
}
