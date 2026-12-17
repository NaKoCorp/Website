// Hourly watch of NakoCorp's Barking fleet, in a job without any secret:
//
//   BARKING_RELAY_ID=<relay id> node scripts/watch-fleet.js
//
// Every address of gate.barking.nakocorp.com must serve the same day keys,
// tomorrow's included, and every address of push.barking.nakocorp.com must
// answer (lib/watch-fleet.js). It asks with `barking gate-keys`, from the
// command line of the latest Barking release, checked against its
// SHA256SUMS (or the one BARKING_CLI names). Only "does not respond in time"
// means a copy is down. The gate identifier comes from the bulletin online,
// once it verifies; the relay identifier from the repository variable
// BARKING_RELAY_ID, which scripts/fleet.sh apply (Barking) keeps up to date.
// On a runner without IPv6 (GitHub's hosted runners), AAAA addresses are
// skipped and the log says so. Exits with 1 when any copy differs or does not answer, so the run fails
// and GitHub notifies. Only NakoCorp's own server addresses (public DNS)
// reach the logs.

import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { promises as dns } from "node:dns";
import { connect } from "node:net";
import { chmodSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { verify } from "../lib/moderation.js";
import { watchFleet } from "../lib/watch-fleet.js";

const REPO = "NaKoCorp/Barking";
const TARGET = process.env.CENSUS_TARGET || "x86_64-unknown-linux-musl";
const LIVE = process.env.BULLETIN_URL || "https://www.nakocorp.com/moderation/bulletin.json";

async function get(url, api = false) {
  const headers = { "user-agent": "nakocorp-site-watch-fleet" };
  if (api) headers.accept = "application/vnd.github+json";
  if (api && process.env.GITHUB_TOKEN) headers.authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  const res = await fetch(url, { headers, signal: AbortSignal.timeout(60_000) });
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  return res;
}

const sha256 = (buf) => createHash("sha256").update(buf).digest("hex");

/** The command line of the latest release that ships one, checked against its SHA256SUMS. */
async function commandLine() {
  if (process.env.BARKING_CLI) return process.env.BARKING_CLI;
  const res = await get(`https://api.github.com/repos/${REPO}/releases?per_page=20`, true);
  const r = (await res.json())
    .filter((x) => !x.draft && !x.prerelease)
    .map((x) => ({ tag: x.tag_name, bin: `barking-cli-${x.tag_name.replace(/^v/, "")}-${TARGET}`, names: new Set(x.assets.map((a) => a.name)) }))
    .find((x) => x.names.has(x.bin) && x.names.has("SHA256SUMS"));
  if (!r) throw new Error("no Barking release ships a command line");
  const base = `https://github.com/${REPO}/releases/download/${r.tag}`;
  const [bin, sums] = await Promise.all([
    get(`${base}/${r.bin}`).then((x) => x.arrayBuffer()),
    get(`${base}/SHA256SUMS`).then((x) => x.text()),
  ]);
  const expected = sums.split("\n").map((l) => l.trim().split(/\s+/)).find(([, name]) => name?.replace(/^\*/, "") === r.bin)?.[0];
  if (!expected || expected !== sha256(Buffer.from(bin))) throw new Error(`${r.bin} does not match SHA256SUMS`);
  const exe = join(mkdtempSync(join(tmpdir(), "barking-watch-")), r.bin);
  writeFileSync(exe, Buffer.from(bin));
  chmodSync(exe, 0o755);
  return exe;
}

/**
 * `barking gate-keys target id`, as { status, keys }: "keys", "timeout" (does
 * not respond in time), "wrongid" (the pinned handshake fails: "cannot connect
 * to the node"), or "refused" (the copy has the identity but serves no keys).
 */
function gateKeysWith(exe) {
  return (target, id) =>
    new Promise((resolve, reject) => {
      let child;
      try {
        child = spawn(exe, ["gate-keys", target, id], { stdio: ["ignore", "pipe", "pipe"], env: { PATH: process.env.PATH } });
      } catch (e) {
        // ENOEXEC and the like: the command line itself cannot run here (another
        // platform's build: set CENSUS_TARGET). Not a fleet problem.
        return reject(new Error(`cannot run ${exe}: ${e.code ?? e.message} (CENSUS_TARGET picks the build)`));
      }
      let out = "";
      let err = "";
      child.stdout.on("data", (d) => (out += d));
      child.stderr.on("data", (d) => (err += d));
      const timer = setTimeout(() => child.kill("SIGKILL"), 90_000);
      child.on("error", () => resolve({ status: "refused" }));
      child.on("close", (status) => {
        clearTimeout(timer);
        if (status === 0) {
          try {
            return resolve({ status: "keys", keys: JSON.parse(out) });
          } catch {
            return resolve({ status: "refused" });
          }
        }
        if (/does not respond in time/.test(err) || status === null) return resolve({ status: "timeout" });
        resolve({ status: /cannot connect to the node/.test(err) ? "wrongid" : "refused" });
      });
    });
}

async function resolveAll(name) {
  const [v4, v6] = await Promise.all([dns.resolve4(name).catch(() => []), dns.resolve6(name).catch(() => [])]);
  return [...v4, ...v6].sort();
}

async function gateId() {
  const payload = verify(Buffer.from(await (await get(LIVE)).arrayBuffer()));
  return payload.admission?.gates?.[0]?.id ?? "";
}

/** Whether this machine reaches the IPv6 internet (GitHub's hosted runners do not). */
function hasIpv6() {
  return new Promise((resolve) => {
    const socket = connect({ host: "2001:4860:4860::8888", port: 443, family: 6, timeout: 5000 });
    const done = (ok) => {
      socket.destroy();
      resolve(ok);
    };
    socket.on("connect", () => done(true));
    socket.on("timeout", () => done(false));
    socket.on("error", () => done(false));
  });
}

const ipv6 = await hasIpv6();
if (!ipv6) console.log("No IPv6 here: only the IPv4 addresses of the fleet are checked.");
const result = await watchFleet({
  resolve: resolveAll,
  gateKeys: gateKeysWith(await commandLine()),
  gateId: await gateId(),
  relayId: process.env.BARKING_RELAY_ID ?? "",
  now: new Date(),
  ipv6,
});
for (const p of result.problems) console.log(`::error title=Barking fleet::${p}`);
console.log(result.ok ? "Barking fleet: every gate and relay copy answers the same." : `Barking fleet: ${result.problems.length} problem(s).`);
process.exit(result.ok ? 0 : 1);
