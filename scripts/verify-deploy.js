// Checks that the live site serves every file of the deployed build whole
// (lib/deploy-check.js), run by the Pages workflow after each deploy:
//
//   node scripts/verify-deploy.js <built site dir> <site url>
//
// Each file is fetched with a fresh query string, so the CDN passes it to
// Pages instead of answering from its cache. A file that differs is fetched
// again, a few times over a couple of minutes, since a deploy can take a
// moment to reach every server. Exits 1, listing the files, if some still
// differ.
//
// Environment:
//   VERIFY_ROUNDS   how many times to check the files that differ (default 5)
//   VERIFY_WAIT     seconds between two rounds (default 30)

import { findMismatches, siteManifest } from "../lib/deploy-check.js";

const [dir, url] = process.argv.slice(2);
if (!dir || !url) {
  console.error("usage: node scripts/verify-deploy.js <built site dir> <site url>");
  process.exit(2);
}
const base = url.endsWith("/") ? url : `${url}/`;
const rounds = Number(process.env.VERIFY_ROUNDS || 5);
const wait = Number(process.env.VERIFY_WAIT || 30);

const fetchFile = async (path) => {
  const res = await fetch(`${base}${path}?verify=${Date.now()}-${Math.random().toString(36).slice(2)}`, {
    redirect: "manual",
    signal: AbortSignal.timeout(30_000),
  });
  return { status: res.status, bytes: Buffer.from(await res.arrayBuffer()) };
};

let todo = siteManifest(dir);
console.log(`Checking ${todo.length} files against ${base}`);
for (let round = 1; ; round++) {
  todo = await findMismatches(todo, fetchFile);
  if (todo.length === 0) {
    console.log("Every file is served as built.");
    process.exit(0);
  }
  console.log(`Round ${round}: ${todo.length} files differ.`);
  if (round >= rounds) break;
  await new Promise((r) => setTimeout(r, wait * 1000));
}
for (const f of todo.slice(0, 50)) console.error(`  /${f.path}: ${f.reason}`);
if (todo.length > 50) console.error(`  … and ${todo.length - 50} more`);
console.error(`::error::${todo.length} files are not served as built.`);
process.exit(1);
