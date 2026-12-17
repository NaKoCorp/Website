// Checks that GitHub Pages serves the site as it was built
// (scripts/verify-deploy.js, run by the Pages workflow after each deploy).
//
// Some deploys have come out with files served empty (200, 0 bytes) though
// the uploaded artifact held them whole: chrome.css once, then a hundred pages
// and scripts at once. Nothing in the build can prevent it, so the workflow
// compares every file the site serves with the built one, and deploys again
// when they differ.

import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";

const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");

// Every file of a built site, by served path ("en/docs/index.html"), with its
// size and hash. Dotfiles are left out, except .well-known/: the Pages
// workflow uploads hidden files for it (apple-app-site-association).
export function siteManifest(dir) {
  const files = [];
  const walk = (d) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      if (e.name.startsWith(".") && !(d === dir && e.name === ".well-known")) continue;
      const p = join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.isFile()) {
        const bytes = readFileSync(p);
        files.push({ path: relative(dir, p).split(sep).join("/"), size: bytes.length, sha256: sha256(bytes) });
      }
    }
  };
  walk(dir);
  return files.sort((a, b) => a.path.localeCompare(b.path));
}

// The files of `manifest` that `fetchFile(path)` does not return whole. It
// resolves to { status, bytes }, or throws. At most `concurrency` at once.
export async function findMismatches(manifest, fetchFile, { concurrency = 4 } = {}) {
  const bad = [];
  let next = 0;
  const worker = async () => {
    while (next < manifest.length) {
      const f = manifest[next++];
      let got;
      try {
        got = await fetchFile(f.path);
      } catch (e) {
        bad.push({ ...f, reason: `fetch failed: ${e.message}` });
        continue;
      }
      if (got.status !== 200) bad.push({ ...f, reason: `HTTP ${got.status}` });
      else if (got.bytes.length !== f.size) bad.push({ ...f, reason: `${got.bytes.length} bytes served, ${f.size} built` });
      else if (sha256(got.bytes) !== f.sha256) bad.push({ ...f, reason: "content differs" });
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, manifest.length) }, worker));
  return bad.sort((a, b) => a.path.localeCompare(b.path));
}
