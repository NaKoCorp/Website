// Signs the moderation bulletin (Barking anti-abuse spec §6.4) for the Pages
// workflow's `sign` job, the only job that sees MODERATION_BULLETIN_KEY. It
// imports node:crypto only, so it runs without `npm ci`: no dependency code
// runs next to the key.
//
//   node scripts/sign-bulletin.js            signs moderation/exclusions.json
//                                            into moderation/bulletin.json
//   node scripts/sign-bulletin.js --payload  prints the payload instead, for
//                                            `barking bulletin sign-reserve`
//
// The file is checked against the pinned keys of lib/moderation.js before it
// is written: a key that Barking does not pin fails here, not on phones.

import { readFileSync, writeFileSync } from "node:fs";
import { buildPayload, keyFromSecret, signFile, validateSource, verify } from "../lib/moderation.js";

const SOURCE = "moderation/exclusions.json";
const OUT = "moderation/bulletin.json";

const source = validateSource(JSON.parse(readFileSync(SOURCE, "utf8")));
const payload = buildPayload(source, Math.floor(Date.now() / 1000));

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
  console.log(`Signed ${OUT}: ${source.exclusions.length} exclusion(s).`);
}
