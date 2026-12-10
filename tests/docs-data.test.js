import { test } from "node:test";
import assert from "node:assert/strict";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { imageSize, leadPages, loadDocs } from "../lib/docs.js";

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
  assert.equal(docs.pages.length, 2 * (3 + 2 + 2));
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
  assert.deepEqual(page(docs, "0.11", "fr", "cli/sync").next, { path: "app", title: "L’app iPhone" });
  assert.equal(page(docs, "0.11", "fr", "app/help").next, null);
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
  const empty = { versions: [], pages: [], toc: {}, renders: [], homes: [] };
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

test("invalid front matter names the page", () => {
  run(
    (dir) => {
      const f = join(dir, "0.11/docs/fr/cli/sync.md");
      writeFileSync(f, readFileSync(f, "utf8").replace(/^description: .*$/m, "description: L'app iPhone : votre nom"));
    },
    (load) => assert.throws(load, /docs 0\.11: fr\/cli\/sync\.md: invalid front matter/),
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

const render = (docs, url) => docs.renders.find((r) => r.url === url);

test("a latest page renders twice: unversioned and versioned, both canonical to the first", () => {
  const docs = loadDocs(FIXTURE);
  const plain = render(docs, "/en/docs/cli/sync/");
  const versioned = render(docs, "/en/docs/0.11/cli/sync/");
  assert.equal(plain.versioned, false);
  assert.equal(versioned.versioned, true);
  for (const r of [plain, versioned]) {
    assert.equal(r.canonicalUrl, "/en/docs/cli/sync/");
    assert.equal(r.robots, null);
    assert.equal(r.latestUrl, null);
    assert.equal(r.title, "Syncing");
    assert.deepEqual(r.alternates, [
      { lang: "en", url: "/en/docs/cli/sync/" },
      { lang: "fr", url: "/fr/docs/cli/sync/" },
    ]);
  }
  assert.equal(plain.twinUrl, "/fr/docs/cli/sync/");
  assert.equal(versioned.twinUrl, "/fr/docs/0.11/cli/sync/");
  // 0.10 pages once each, 0.11 pages twice: 2 langs x (2 + 5 x 2).
  assert.equal(docs.renders.length, 2 * (2 + 5 * 2));
  assert.equal(new Set(docs.renders.map((r) => r.url)).size, docs.renders.length);
});

test("an old page is noindex, canonical to itself, and points at the latest twin", () => {
  const docs = loadDocs(FIXTURE);
  const r = render(docs, "/fr/docs/0.10/cli/");
  assert.equal(r.canonicalUrl, "/fr/docs/0.10/cli/");
  assert.equal(r.robots, "noindex");
  assert.equal(r.latestUrl, "/fr/docs/cli/");
  assert.equal(r.twinUrl, "/en/docs/0.10/cli/");
  assert.equal(render(docs, "/en/docs/0.10/cli/sync/"), undefined);
});

test("version links go to the same page, or to the home of a version without it", () => {
  const docs = loadDocs(FIXTURE);
  assert.deepEqual(render(docs, "/en/docs/cli/sync/").versionLinks, [
    { id: "0.11", release: "0.11.2", latest: true, url: "/en/docs/cli/sync/", current: true },
    { id: "0.10", release: "0.10.4", latest: false, url: "/en/docs/0.10/", current: false },
  ]);
  assert.deepEqual(
    render(docs, "/en/docs/0.10/cli/").versionLinks.map((v) => [v.url, v.current]),
    [["/en/docs/cli/", false], ["/en/docs/0.10/cli/", true]],
  );
});

test("an old page the latest release dropped points at the latest home", () => {
  run(
    (dir) => {
      writeFileSync(join(dir, "0.10/docs/toc.yml"), "sections:\n  - id: start\n    pages: [index]\n  - id: cli\n    pages: [index, old]\n");
      for (const l of ["en", "fr"]) {
        writeFileSync(join(dir, `0.10/docs/${l}/cli/old.md`), "---\ntitle: Old\ndescription: o\n---\n\nx\n");
      }
    },
    (load) => assert.equal(render(load(), "/en/docs/0.10/cli/old/").latestUrl, "/en/docs/"),
  );
});

test("homes: one per version and language, the latest also versioned", () => {
  const { homes } = loadDocs(FIXTURE);
  assert.deepEqual(homes.map((h) => h.url).sort(), [
    "/en/docs/", "/en/docs/0.10/", "/en/docs/0.11/", "/fr/docs/", "/fr/docs/0.10/", "/fr/docs/0.11/",
  ]);
  const old = homes.find((h) => h.url === "/fr/docs/0.10/");
  assert.equal(old.version, "0.10");
  assert.equal(old.release, "0.10.4");
  assert.equal(old.lang, "fr");
  assert.equal(old.robots, "noindex");
  assert.equal(old.canonicalUrl, "/fr/docs/0.10/");
  assert.equal(old.latestUrl, "/fr/docs/");
  assert.equal(old.twinUrl, "/en/docs/0.10/");
  assert.deepEqual(old.versionLinks.map((v) => v.url), ["/fr/docs/", "/fr/docs/0.10/"]);
  const latest = homes.find((h) => h.url === "/en/docs/0.11/");
  assert.equal(latest.canonicalUrl, "/en/docs/");
  assert.equal(latest.robots, null);
});

test("a home card lists the pages after the index, filled up to the count", () => {
  const toc = loadDocs(FIXTURE).toc["0.11"];
  const paths = (list) => list.map((p) => p.path);
  assert.deepEqual(paths(leadPages(toc, "cli", 3)), ["cli/sync"]);
  assert.deepEqual(paths(leadPages(toc, "app", 3, ["cli/sync", "app/help", "nope"])), ["app/help", "cli/sync"]);
  assert.deepEqual(paths(leadPages(toc, "app", 1, ["cli/sync"])), ["app/help"]);
  assert.deepEqual(leadPages(toc, "security", 3, ["cli/sync"]), []);
});

test("imageSize reads a PNG's header; any other file is null", () => {
  assert.deepEqual(imageSize("tests/fixtures/docs/0.11/docs/assets/screens/x-light.png"), { width: 60, height: 130 });
  assert.equal(imageSize("tests/fixtures/docs/0.11/docs/assets/screens/none.png"), null);
  assert.equal(imageSize("package.json"), null);
});
