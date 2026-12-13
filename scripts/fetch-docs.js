// Fetches the documentation of each Barking release into the cache the build
// reads (src/_data/docs.js): <dir>/<X.Y>/docs/ next to <dir>/<X.Y>/release.json.
//
//   node scripts/fetch-docs.js            fetch into the cache
//   node scripts/fetch-docs.js --plan     print the releases it would fetch
//                                         (one "<X.Y>=<X.Y.Z>" per line), nothing else
//
// barking-docs.json sets the repo and the oldest minor (floor). With no
// "latest" the site follows Barking: each new vX.Y.Z tag is documented at the
// next build (the Pages workflow runs hourly). A "latest" pins the newest
// release instead, which must then be tagged. Environment:
//   BARKING_DOCS_DIR    cache directory (default .docs-cache)
//   BARKING_DOCS_LOCAL  path to a Barking checkout: use its docs/ as the latest
//                       release instead of downloading anything
//   BARKING_DOCS_CONFIG config file (default barking-docs.json)
//
// A release lands in the cache all at once: it is extracted next to its
// destination and renamed into place, so a failure never leaves a half-written
// <dir>/<X.Y>.

import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { assertLatestReleased, pickReleases } from "../lib/docs-versions.js";

const dir = process.env.BARKING_DOCS_DIR || ".docs-cache";
const local = process.env.BARKING_DOCS_LOCAL;
const planOnly = process.argv.includes("--plan");
const config = JSON.parse(readFileSync(process.env.BARKING_DOCS_CONFIG || "barking-docs.json", "utf8"));

const fail = (message) => {
  console.error(`docs: ${message}`);
  process.exit(1);
};

const cachedRelease = (id) => {
  try {
    return JSON.parse(readFileSync(join(dir, id, "release.json"), "utf8")).version;
  } catch {
    return null;
  }
};

/** Puts a release in the cache: `fill(tmp)` writes docs/ and release.json, then it is renamed into place. */
function install(id, release, fill) {
  mkdirSync(dir, { recursive: true });
  const tmp = mkdtempSync(join(dir, ".tmp-"));
  try {
    fill(tmp);
    writeFileSync(join(tmp, "release.json"), `${JSON.stringify({ version: release })}\n`);
    rmSync(join(dir, id), { recursive: true, force: true });
    renameSync(tmp, join(dir, id));
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

/** Removes the cached minors outside `keep`, and leftover temp dirs; nothing else. */
function prune(keep) {
  if (!existsSync(dir)) return;
  for (const e of readdirSync(dir)) {
    if (/^\d+\.\d+$|^\.tmp-/.test(e) && !keep.includes(e)) rmSync(join(dir, e), { recursive: true, force: true });
  }
}

function download(release) {
  const url = `https://codeload.github.com/${config.repo}/tar.gz/refs/tags/v${release}`;
  return (tmp) => {
    const archive = join(tmp, "release.tar.gz");
    execFileSync("curl", ["-fsSL", "--retry", "3", "-o", archive, url], { stdio: ["ignore", "inherit", "inherit"] });
    // The tarball's top directory is <repo>-<release>/; naming the member
    // (not a glob) works with both GNU and BSD tar.
    const top = `${config.repo.split("/")[1]}-${release}`;
    execFileSync("tar", ["-xzf", archive, "--strip-components=1", "-C", tmp, `${top}/docs`], { stdio: "inherit" });
    rmSync(archive);
    if (!existsSync(join(tmp, "docs"))) throw new Error(`v${release} has no docs/ directory`);
  };
}

try {
  if (local) {
    // Pinned, or the checkout's own version (release-please keeps it).
    let release = config.latest;
    if (release == null) {
      try {
        release = JSON.parse(readFileSync(join(local, ".release-please-manifest.json"), "utf8"))["."];
      } catch {
        fail(`no "latest" in the config and no version in ${local}/.release-please-manifest.json`);
      }
    }
    const id = release.split(".").slice(0, 2).join(".");
    if (!existsSync(join(local, "docs"))) fail(`${local}/docs does not exist`);
    install(id, release, (tmp) => cpSync(join(local, "docs"), join(tmp, "docs"), { recursive: true }));
    prune([id]);
    console.log(`docs: ${id} (${release}) copied from ${local}`);
  } else {
    const refs = execFileSync("git", ["ls-remote", "--tags", `https://github.com/${config.repo}`], { encoding: "utf8" })
      .split("\n")
      .map((line) => line.split("\t")[1])
      .filter(Boolean);
    // A pinned release must exist: without it the site would publish less
    // documentation than barking-docs.json promises (or none at all).
    if (config.latest != null) assertLatestReleased(refs, config.latest);
    const releases = pickReleases(refs, config.floor, config.latest);
    if (releases.length === 0) fail(`no release of ${config.repo} from ${config.floor} up to ${config.latest ?? "the newest"}`);
    if (planOnly) {
      for (const { id, release } of releases) console.log(`${id}=${release}`);
      process.exit(0);
    }
    prune(releases.map((r) => r.id));
    for (const { id, release } of releases) {
      if (cachedRelease(id) === release) {
        console.log(`docs: ${id} (${release}) already cached`);
        continue;
      }
      install(id, release, download(release));
      console.log(`docs: ${id} (${release}) fetched`);
    }
  }
} catch (error) {
  fail(error.message);
}
