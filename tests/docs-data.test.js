import { test } from "node:test";
import assert from "node:assert/strict";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadDocs } from "../lib/docs.js";

const FIXTURE = "tests/fixtures/docs";

/** Loads a throwaway copy of the fixture after `edit` modified it. */
function run(edit, check) {
  const dir = mkdtempSync(join(tmpdir(), "docs-"));
  try {
    cpSync(FIXTURE, dir, { recursive: true });
    edit(dir);
    check(() => loadDocs(dir));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const page = (docs, version, lang, path) =>
  docs.pages.find((p) => p.version === version && p.lang === lang && p.path === path);

test("versions load newest first with latest on the newest", () => {
  const { versions } = loadDocs(FIXTURE);
  assert.deepEqual(versions, [
    { id: "0.11", release: "0.11.2", latest: true },
    { id: "0.10", release: "0.10.4", latest: false },
  ]);
});

test("every page of every version and language is loaded", () => {
  const docs = loadDocs(FIXTURE);
  assert.equal(docs.pages.length, 2 * (3 + 2));
  const p = page(docs, "0.11", "fr", "cli/sync");
  assert.equal(p.title, "Synchronisation");
  assert.equal(p.section, "cli");
  assert.equal(p.release, "0.11.2");
  assert.equal(p.latest, true);
  assert.equal(p.sourcePath, "docs/fr/cli/sync.md");
  assert.match(p.body, /La commande sync/);
  assert.ok(p.description);
});

test("a section index is addressed by the section id", () => {
  const docs = loadDocs(FIXTURE);
  assert.ok(page(docs, "0.11", "en", "cli"));
  assert.ok(page(docs, "0.11", "en", "start"));
  assert.equal(page(docs, "0.11", "en", "cli/index"), undefined);
});

test("versionsWithPage lists the versions that have the page", () => {
  const docs = loadDocs(FIXTURE);
  assert.deepEqual(page(docs, "0.11", "en", "cli/sync").versionsWithPage, ["0.11"]);
  assert.deepEqual(page(docs, "0.10", "en", "cli").versionsWithPage, ["0.11", "0.10"]);
});

test("prev and next follow the toc order across sections", () => {
  const docs = loadDocs(FIXTURE);
  const cli = page(docs, "0.11", "en", "cli");
  assert.deepEqual(cli.prev, { path: "start", title: "Getting started" });
  assert.deepEqual(cli.next, { path: "cli/sync", title: "Syncing" });
  assert.equal(page(docs, "0.11", "en", "start").prev, null);
  assert.equal(page(docs, "0.11", "fr", "cli/sync").next, null);
  // 0.10 has no sync page: cli is last there.
  assert.equal(page(docs, "0.10", "en", "cli").next, null);
});

test("toc gives section and page titles per language", () => {
  const { toc } = loadDocs(FIXTURE);
  assert.deepEqual(Object.keys(toc), ["0.11", "0.10"]);
  assert.deepEqual(toc["0.11"][1], {
    id: "cli",
    titles: { en: "Command line", fr: "Ligne de commande" },
    pages: [
      { path: "cli", titles: { en: "Command line", fr: "Ligne de commande" } },
      { path: "cli/sync", titles: { en: "Syncing", fr: "Synchronisation" } },
    ],
  });
});

test("an empty or missing directory yields no docs", () => {
  const empty = { versions: [], pages: [], toc: {} };
  assert.deepEqual(loadDocs("tests/fixtures/does-not-exist"), empty);
  run(
    (dir) => rmSync(join(dir, "0.10"), { recursive: true }) || rmSync(join(dir, "0.11"), { recursive: true }),
    (load) => assert.deepEqual(load(), empty),
  );
});

test("a page missing in one language is an error", () => {
  run(
    (dir) => rmSync(join(dir, "0.11/docs/fr/cli/sync.md")),
    (load) => assert.throws(load, new Error("docs 0.11: missing fr/cli/sync.md")),
  );
});

test("a page absent from toc.yml is an error", () => {
  run(
    (dir) => {
      for (const l of ["en", "fr"]) {
        writeFileSync(join(dir, `0.11/docs/${l}/cli/x.md`), "---\ntitle: X\ndescription: x\n---\n\nx\n");
      }
    },
    (load) => assert.throws(load, new Error("docs 0.11: not in toc.yml: en/cli/x.md")),
  );
});

test("a page without a title is an error", () => {
  run(
    (dir) => {
      const f = join(dir, "0.11/docs/en/cli/sync.md");
      writeFileSync(f, readFileSync(f, "utf8").replace(/^title: .*\n/m, ""));
    },
    (load) => assert.throws(load, /docs 0\.11: en\/cli\/sync\.md: missing title/),
  );
});

test("a release directory without release.json is an error", () => {
  run(
    (dir) => rmSync(join(dir, "0.11/release.json")),
    (load) => assert.throws(load, new Error("docs 0.11: missing release.json")),
  );
});

test("directories that are not versions are ignored", () => {
  run(
    (dir) => mkdirSync(join(dir, "scratch")),
    (load) => assert.equal(load().versions.length, 2),
  );
});
