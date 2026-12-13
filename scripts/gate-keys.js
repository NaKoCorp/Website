// The admission gate's public day keys for the moderation bulletin (Barking
// anti-abuse spec §8.5), read in a job of their own, without any secret: the
// `sign` job gets the result as data and checks it again before signing.
//
//   node scripts/gate-keys.js
//
// For each gate of moderation/exclusions.json (`admission.gates`) it runs
// `barking gate-keys <host:port> <id>` with the command line of the latest
// Barking releases, each checked against its release's SHA256SUMS (or the
// one BARKING_CLI names). If no gate answers, it takes the keys of the
// bulletin online, once it verifies against the pinned keys. It writes
// moderation/gate-keys.fetched.json: { source: "gate" | "bulletin" | "none",
// keys: [{ day, n }] }. The command line prints keys only: no address of
// anyone reaches the logs.

import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { FETCHED_KEYS, validateDayKeys, validateSource, verify } from "../lib/moderation.js";

const REPO = "NaKoCorp/Barking";
const TARGET = process.env.CENSUS_TARGET || "x86_64-unknown-linux-musl";
const LIVE = process.env.BULLETIN_URL || "https://www.nakocorp.com/moderation/bulletin.json";
const OUT = join("moderation", FETCHED_KEYS);
/** Releases tried, newest first: an older one may not speak to the gate. */
const RELEASES = 3;

const warn = (message) => console.log(`::warning title=Gate keys::${message}`);

async function get(url, api = false) {
  const headers = { "user-agent": "nakocorp-site-gate-keys" };
  if (api) headers.accept = "application/vnd.github+json";
  if (api && process.env.GITHUB_TOKEN) headers.authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  const res = await fetch(url, { headers, signal: AbortSignal.timeout(60_000) });
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  return res;
}

const sha256 = (buf) => createHash("sha256").update(buf).digest("hex");

/** Paths of command lines to try: BARKING_CLI, or the latest releases'. */
async function commandLines() {
  if (process.env.BARKING_CLI) return [process.env.BARKING_CLI];
  const res = await get(`https://api.github.com/repos/${REPO}/releases?per_page=20`, true);
  const list = (await res.json())
    .filter((r) => !r.draft && !r.prerelease)
    .map((r) => ({ tag: r.tag_name, bin: `barking-cli-${r.tag_name.replace(/^v/, "")}-${TARGET}`, names: new Set(r.assets.map((a) => a.name)) }))
    .filter((r) => r.names.has(r.bin) && r.names.has("SHA256SUMS"))
    .slice(0, RELEASES);
  const dir = mkdtempSync(join(tmpdir(), "barking-gate-keys-"));
  const paths = [];
  for (const r of list) {
    const base = `https://github.com/${REPO}/releases/download/${r.tag}`;
    try {
      const [bin, sums] = await Promise.all([
        get(`${base}/${r.bin}`).then((x) => x.arrayBuffer()),
        get(`${base}/SHA256SUMS`).then((x) => x.text()),
      ]);
      const expected = sums.split("\n").map((l) => l.trim().split(/\s+/)).find(([, name]) => name?.replace(/^\*/, "") === r.bin)?.[0];
      if (!expected || expected !== sha256(Buffer.from(bin))) throw new Error(`${r.bin} does not match SHA256SUMS`);
      const exe = join(dir, r.bin);
      writeFileSync(exe, Buffer.from(bin));
      chmodSync(exe, 0o755);
      paths.push(exe);
    } catch (e) {
      warn(e.message);
    }
  }
  return paths;
}

/** The day keys `exe` reads from `gate`, or null. */
function run(exe, gate) {
  return new Promise((resolve) => {
    const child = spawn(exe, ["gate-keys", `${gate.host}:${gate.port}`, gate.id], {
      stdio: ["ignore", "pipe", "ignore"],
      env: { PATH: process.env.PATH },
    });
    let out = "";
    child.stdout.on("data", (d) => (out += d));
    const timer = setTimeout(() => child.kill("SIGKILL"), 60_000);
    child.on("error", () => resolve(null));
    child.on("close", (status) => {
      clearTimeout(timer);
      if (status !== 0) return resolve(null);
      try {
        resolve(validateDayKeys(JSON.parse(out), "gate"));
      } catch {
        resolve(null);
      }
    });
  });
}

/** The keys of the first gate that answers, with the first command line that can ask. */
async function fromGates(gates) {
  const exes = await commandLines();
  for (const gate of gates) {
    for (const exe of exes) {
      const keys = await run(exe, gate);
      if (keys?.length) return keys;
    }
  }
  return null;
}

/** The keys of the bulletin online, if it verifies and has any. */
async function fromLive() {
  const bytes = Buffer.from(await (await get(LIVE)).arrayBuffer());
  const payload = verify(bytes);
  return payload.admission?.keys ? validateDayKeys(payload.admission.keys, "live bulletin") : [];
}

async function main() {
  const source = validateSource(JSON.parse(readFileSync("moderation/exclusions.json", "utf8")));
  if (!source.admission) return { source: "none", keys: [] };
  if (source.admission.gates.length) {
    try {
      const keys = await fromGates(source.admission.gates);
      if (keys) return { source: "gate", keys };
      warn("no gate answered: the keys of the bulletin online are kept");
    } catch (e) {
      warn(`${e.message}: the keys of the bulletin online are kept`);
    }
  }
  try {
    return { source: "bulletin", keys: await fromLive() };
  } catch (e) {
    warn(`${e.message}: no day key read`);
    return { source: "none", keys: [] };
  }
}

const result = await main();
writeFileSync(OUT, `${JSON.stringify(result, null, 2)}\n`);
console.log(`Gate keys: ${result.keys.length} from ${result.source}.`);
