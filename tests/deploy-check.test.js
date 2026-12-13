import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { findMismatches, siteManifest } from "../lib/deploy-check.js";

const HOME = "<!DOCTYPE html><p>home</p>";
const CSS = ".site-header { display: flex }";

const site = () => {
  const dir = mkdtempSync(join(tmpdir(), "deploy-check-"));
  mkdirSync(join(dir, "assets/blog"), { recursive: true });
  writeFileSync(join(dir, "index.html"), HOME);
  writeFileSync(join(dir, "assets/blog/chrome.css"), CSS);
  writeFileSync(join(dir, ".nojekyll"), "");
  return dir;
};

const whole = (path) => ({ status: 200, bytes: Buffer.from(path === "index.html" ? HOME : CSS) });

test("the manifest lists every served file by its path, dotfiles left out", () => {
  const m = siteManifest(site());
  assert.deepEqual(m.map((f) => f.path), ["assets/blog/chrome.css", "index.html"]);
  assert.equal(m[0].size, CSS.length);
});

test("a file served whole passes; empty, changed, missing or unreachable ones do not", async () => {
  const m = siteManifest(site());
  assert.deepEqual(await findMismatches(m, async (p) => whole(p)), []);

  const empty = await findMismatches(m, async (p) => (p.endsWith(".css") ? { status: 200, bytes: Buffer.alloc(0) } : whole(p)));
  assert.deepEqual(empty.map((f) => [f.path, f.reason]), [["assets/blog/chrome.css", `0 bytes served, ${CSS.length} built`]]);

  const changed = await findMismatches(m, async (p) =>
    p.endsWith(".css") ? { status: 200, bytes: Buffer.from(".site-header { display: grid }") } : whole(p),
  );
  assert.deepEqual(changed.map((f) => f.reason), ["content differs"]);

  const missing = await findMismatches(m, async () => ({ status: 404, bytes: Buffer.alloc(0) }));
  assert.deepEqual(missing.map((f) => f.reason), ["HTTP 404", "HTTP 404"]);

  const down = await findMismatches(m, async () => {
    throw new Error("timeout");
  });
  assert.deepEqual(down.map((f) => f.reason), ["fetch failed: timeout", "fetch failed: timeout"]);
});
