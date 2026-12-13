// Signs the moderation bulletin (Barking anti-abuse spec §6.4) for the Pages
// workflow's `sign` job, the only job that sees MODERATION_BULLETIN_KEY. It
// imports node:crypto only, so it runs without `npm ci`: no dependency code
// runs next to the key.
//
//   node scripts/sign-bulletin.js            signs moderation/exclusions.json
//                                            into moderation/bulletin.json,
//                                            with the gate's day keys when the
//                                            source has an `admission` entry
//   node scripts/sign-bulletin.js --payload  prints the payload instead, for
//                                            `barking bulletin sign-reserve`
//
// The file is checked against the pinned keys of lib/moderation.js before it
// is written: a key that Barking does not pin fails here, not on phones.

import { readFileSync, writeFileSync } from "node:fs";
import { buildPayload, keyFromSecret, readDayKeys, signFile, validateSource, verify } from "../lib/moderation.js";

const SOURCE = "moderation/exclusions.json";
const OUT = "moderation/bulletin.json";

const source = validateSource(JSON.parse(readFileSync(SOURCE, "utf8")));
const now = Math.floor(Date.now() / 1000);
// The gate's day keys (anti-abuse spec §8.5): the gate-keys job's file, the
// committed one, checked here again before they are signed.
const keys = source.admission ? readDayKeys("moderation", now) : [];
const payload = buildPayload(source, now, keys);

if (process.argv.includes("--payload")) {
  process.stdout.write(payload);
} else {
  const secret = process.env.MODERATION_BULLETIN_KEY;
  if (!secret) {
    console.error("MODERATION_BULLETIN_KEY is not set: nothing signed.");
    process.exit(1);
  }
  const file = signFile(payload, [keyFromSecret(secret)]);
  verify(file);
  writeFileSync(OUT, file);
  const section = source.admission
    ? `, admission ${source.admission.open ? "open" : "closed"} with ${keys.length} day key(s)`
    : "";
  console.log(`Signed ${OUT}: ${source.exclusions.length} exclusion(s)${section}.`);
}
