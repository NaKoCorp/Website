import { rmSync } from "node:fs";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Eleventy from "@11ty/eleventy";

// Never read by a build: a test that wants documentation sets
// BARKING_DOCS_DIR itself (to a fixture), so a .docs-cache/ fetched at the
// repo root for a preview does not leak into the tests.
const NO_DOCS = join(tmpdir(), "nakocorp-no-docs-cache");

// Folders of builds that threw, removed once when the process exits.
const failedOutDirs = new Set();

// Builds `input` with the repo's Eleventy config into a fresh temporary
// directory and returns that directory's path. BLOG_DRAFTS is set for the
// duration of the build only, and BARKING_DOCS_DIR too when the caller has not
// set it.
export async function buildSite({ drafts = false, input = "src" } = {}) {
  const outDir = await mkdtemp(join(tmpdir(), "nakocorp-site-"));
  const previous = process.env.BLOG_DRAFTS;
  const docsDir = process.env.BARKING_DOCS_DIR;
  if (drafts) process.env.BLOG_DRAFTS = "1";
  else delete process.env.BLOG_DRAFTS;
  if (docsDir === undefined) process.env.BARKING_DOCS_DIR = NO_DOCS;
  try {
    const elev = new Eleventy(input, outDir, { configPath: "eleventy.config.js" });
    await elev.write();
  } catch (error) {
    // Eleventy may still be copying passthrough files when a data file throws,
    // and write() gives no way to wait for them. Removing the folder now would
    // make those copies fail with ENOENT after the test has ended, so it stays
    // until the process exits, when nothing can still be copying into it.
    if (failedOutDirs.size === 0) {
      process.once("exit", () => {
        for (const dir of failedOutDirs) rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
      });
    }
    failedOutDirs.add(outDir);
    throw error;
  } finally {
    if (previous === undefined) delete process.env.BLOG_DRAFTS;
    else process.env.BLOG_DRAFTS = previous;
    if (docsDir === undefined) delete process.env.BARKING_DOCS_DIR;
  }
  return outDir;
}
