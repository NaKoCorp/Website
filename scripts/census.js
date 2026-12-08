// Census of the Barking network for the map (/en/network/), run by the Pages
// workflow:
//
//   node scripts/census.js
//
// A Barking release only talks to relays of its own protocol, so no single
// CLI sees the whole network. This runs the CLI of each of the latest
// releases, side by side, and merges what they saw (lib/network.js). A relay
// that answers none of them is not listed: the map never shows a relay that
// stopped answering. If no relay answers at all, the census is empty.
//
// Each CLI is checked against its release's SHA256SUMS before it runs. The
// CLI prints counts only, and only its "Census:" line is passed on: no
// address reaches the logs or the site.
//
// Environment:
//   BARKING_SEEDS     seeds, <id>@<ip:port> (required; read by the CLI)
//   GITHUB_TOKEN      for the GitHub API (optional, avoids its rate limit)
//   CENSUS_RELEASES   how many of the latest releases to run (default 4)
//   CENSUS_DEADLINE   seconds each CLI may run (default 600)
//   CENSUS_OUT        where to write the census (default network/nodes.json)
//   CENSUS_TARGET     CLI build to run (default x86_64-unknown-linux-musl;
//                     aarch64-apple-darwin to try it on a Mac)

import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { cleanCensus, emptyCensus, mergeCensuses } from "../lib/network.js";

const REPO = "NaKoCorp/Barking";
const TARGET = process.env.CENSUS_TARGET || "x86_64-unknown-linux-musl";
const count = Math.max(1, Number.parseInt(process.env.CENSUS_RELEASES ?? "4", 10) || 4);
const deadline = Math.max(30, Number.parseInt(process.env.CENSUS_DEADLINE ?? "600", 10) || 600);
const out = process.env.CENSUS_OUT || "network/nodes.json";

// GitHub annotations: they show on the run's summary, where a green run that
// published nothing new would otherwise go unnoticed.
const warn = (message) => console.log(`::warning title=Census::${message}`);

async function get(url, api = false) {
  const headers = { "user-agent": "nakocorp-site-census" };
  if (api) headers.accept = "application/vnd.github+json";
  if (api && process.env.GITHUB_TOKEN) headers.authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  const res = await fetch(url, { headers, signal: AbortSignal.timeout(60_000) });
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  return res;
}

/** The latest published releases that ship a CLI for this runner. */
async function releases() {
  const res = await get(`https://api.github.com/repos/${REPO}/releases?per_page=20`, true);
  const list = await res.json();
  return list
    .filter((r) => !r.draft && !r.prerelease)
    .map((r) => {
      const version = r.tag_name.replace(/^v/, "");
      const names = new Set(r.assets.map((a) => a.name));
      return { tag: r.tag_name, version, bin: `barking-cli-${version}-${TARGET}`, names };
    })
    .filter((r) => r.names.has(r.bin) && r.names.has("SHA256SUMS"))
    .slice(0, count);
}

const sha256 = (buf) => createHash("sha256").update(buf).digest("hex");

/** Downloads, checks and runs one release's census; its cleaned census, or null. */
async function census(release, dir) {
  const base = `https://github.com/${REPO}/releases/download/${release.tag}`;
  const [bin, sums, ipdb] = await Promise.all([
    get(`${base}/${release.bin}`).then((r) => r.arrayBuffer()),
    get(`${base}/SHA256SUMS`).then((r) => r.text()),
    get(`https://raw.githubusercontent.com/${REPO}/${release.tag}/apple/Barking/Resources/ipdb.bin`).then((r) => r.arrayBuffer()),
  ]);
  const expected = sums.split("\n").map((l) => l.trim().split(/\s+/)).find(([, name]) => name?.replace(/^\*/, "") === release.bin)?.[0];
  if (!expected || expected !== sha256(Buffer.from(bin))) throw new Error(`${release.bin} does not match SHA256SUMS`);

  const exe = join(dir, release.bin);
  writeFileSync(exe, Buffer.from(bin));
  chmodSync(exe, 0o755);
  writeFileSync(join(dir, "ipdb.bin"), Buffer.from(ipdb));
  const file = join(dir, "census.json");

  const code = await new Promise((resolve, reject) => {
    const child = spawn(exe, ["census", "--ipdb", join(dir, "ipdb.bin"), "--out", file, "--deadline", String(deadline)], {
      stdio: ["ignore", "ignore", "pipe"],
      env: { PATH: process.env.PATH, BARKING_SEEDS: process.env.BARKING_SEEDS },
    });
    let err = "";
    child.stderr.on("data", (d) => (err += d));
    // Past its own deadline, with a margin, the CLI is stopped.
    const timer = setTimeout(() => child.kill("SIGKILL"), (deadline + 60) * 1000);
    child.on("error", reject);
    child.on("close", (status) => {
      clearTimeout(timer);
      const line = err.split("\n").find((l) => /^Census: \d+ nodes answered, \d+ did not$/.test(l.trim()));
      console.log(`${release.version}: ${line?.trim() ?? "no count"}`);
      resolve(status);
    });
  });
  if (code !== 0) throw new Error(`the CLI exited with ${code}`);
  let raw;
  try {
    raw = JSON.parse(readFileSync(file, "utf8"));
  } catch {
    // Not the parser's message: it quotes the file.
    throw new Error("the CLI wrote no readable census");
  }
  const cleaned = cleanCensus(raw);
  if (!cleaned) throw new Error("the CLI wrote a census of another schema");
  return cleaned;
}

async function main() {
  if (!process.env.BARKING_SEEDS) {
    warn("BARKING_SEEDS is not set: the census is empty.");
    return emptyCensus(Math.floor(Date.now() / 1000));
  }
  const list = await releases();
  if (!list.length) throw new Error(`no release of ${REPO} ships a CLI for ${TARGET}`);
  console.log(`Census with ${list.map((r) => r.version).join(", ")}`);

  const root = mkdtempSync(join(tmpdir(), "barking-census-"));
  const results = await Promise.all(
    list.map((r) => {
      const dir = join(root, r.version);
      mkdirSync(dir);
      return census(r, dir).catch((e) => {
        // The message names a release or a file, never an address: the CLI's
        // own output is not part of it.
        warn(`${r.version}: ${e.message}`);
        return null;
      });
    }),
  );
  const merged = mergeCensuses(results);
  if (!merged?.nodes.length) {
    warn("No relay answered: the map is empty until the next census.");
    return { ...emptyCensus(Math.floor(Date.now() / 1000)), unreachable: merged?.unreachable ?? 0 };
  }
  return merged;
}

let result;
try {
  result = await main();
} catch (e) {
  warn(`${e.message}: the census is empty.`);
  result = emptyCensus(Math.floor(Date.now() / 1000));
}
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, `${JSON.stringify(result, null, 2)}\n`);
console.log(`${result.nodes.length} relays, ${result.unreachable} more did not answer.`);
