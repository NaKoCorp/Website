import { test } from "node:test";
import assert from "node:assert/strict";
import { readdir, readFile, rm } from "node:fs/promises";
import { join, sep } from "node:path";
import { gzipSync } from "node:zlib";
import { buildSite } from "./helpers/build.js";

// What a page may weigh: its HTML alone, compressed as a server would (gzip,
// level 9). Measured when this test was written: home 46.4 kB (French, the
// heavier), blog index 16.2 kB, heaviest article 24.6 kB. 60 kB leaves the
// home page room for its text to grow. It would not stop a fourth scene by
// itself (one scene's markup is about 11 kB compressed, so a fourth still
// fits): the count of live scenes below is what holds a page to three.
const LIMIT = 60_000;

// Every stylesheet, script and font the site loaded on main before the
// redesign. The token file moved from the blog's folder to the foundation's
// copy: a move, not an addition.
const MAIN = [
  "font /assets/blog/fonts/fira-code-latin-400-normal.woff2",
  "font /assets/blog/fonts/fira-code-latin-500-normal.woff2",
  "font /assets/blog/fonts/fira-code-latin-600-normal.woff2",
  "script /assets/blog/blog.js",
  "script /assets/blog/index.js",
  "script /assets/blog/network.js",
  "script /assets/docs/docs.js",
  "script /assets/js/site.js",
  "stylesheet /assets/blog/blog.css",
  "stylesheet /assets/blog/chrome.css",
  "stylesheet /assets/blog/funding.css",
  "stylesheet /assets/blog/network.css",
  "stylesheet /assets/blog/tokens.css",
  "stylesheet /assets/css/site.css",
  "stylesheet /assets/docs/docs.css",
];
const MOVED = new Map([["stylesheet /assets/blog/tokens.css", "stylesheet /assets/design/tokens.css"]]);
const ADDED = ["script /assets/design/sky.js", "stylesheet /assets/design/sky.css"];

// One build of src/ with the docs fixture, so the docs home counts too.
let built;
function site() {
  built ??= (async () => {
    const previous = process.env.BARKING_DOCS_DIR;
    process.env.BARKING_DOCS_DIR = "tests/fixtures/docs";
    let out;
    try {
      out = await buildSite();
      const files = {};
      for (const entry of await readdir(out, { recursive: true })) {
        if (/\.(html|css)$/.test(entry)) files[entry.split(sep).join("/")] = await readFile(join(out, entry), "utf8");
      }
      return files;
    } finally {
      if (previous === undefined) delete process.env.BARKING_DOCS_DIR;
      else process.env.BARKING_DOCS_DIR = previous;
      if (out) await rm(out, { recursive: true, force: true });
    }
  })();
  return built;
}

const pages = (files) => Object.entries(files).filter(([path]) => path.endsWith(".html"));
const ARTICLE = /^(en|fr)\/blog\/[^/]+\/index\.html$/;
const INDEX = /^(en|fr)\/blog\/index\.html$/;
const gzipped = (html) => gzipSync(html, { level: 9 }).length;
const liveScenes = (html) => (html.match(/<figure\b[^>]*\sdata-sky="/g) ?? []).length;

test("home, blog index and the heaviest article: each page's HTML is under 60 kB gzipped", async () => {
  const files = await site();
  const articles = pages(files).filter(([path]) => ARTICLE.test(path));
  assert.ok(articles.length >= 2, "articles were built");
  const [heaviest] = articles.map(([path, html]) => [path, gzipped(html)]).sort((a, b) => b[1] - a[1]);
  const measured = [
    ...["index.html", "fr/index.html", "en/blog/index.html", "fr/blog/index.html"].map((path) => {
      assert.ok(files[path], `missing ${path}`);
      return [path, gzipped(files[path])];
    }),
    heaviest,
  ];
  const over = measured.filter(([, size]) => size >= LIMIT).map(([path, size]) => `${path}: ${size} B`);
  assert.deepEqual(over, [], `over ${LIMIT} B compressed: lighten the page (a still in place of a live scene lower down), not the number`);
});

test("no page holds more than three live scenes; the index and an article hold one", async () => {
  const files = await site();
  const counts = pages(files).map(([path, html]) => [path, liveScenes(html)]);
  assert.deepEqual(counts.filter(([, n]) => n > 3), [], "more than three live scenes");
  const listed = counts.filter(([path]) => INDEX.test(path) || ARTICLE.test(path));
  assert.ok(listed.length > 2, "the index and the articles were built");
  assert.deepEqual(listed.filter(([, n]) => n !== 1), [], "the blog index and each article hold exactly one live scene");
  // The counter sees what a page holds: the home page shows its three.
  assert.equal(liveScenes(files["index.html"]), 3);
});

// An attribute's value in a tag, quoted with " or ' or not quoted at all.
function attr(tag, name) {
  const m = new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'=<>\`]+))`, "i").exec(tag);
  return m ? (m[1] ?? m[2] ?? m[3]) : undefined;
}
// What a <link rel=preload> fetches, by its `as`.
const PRELOAD = { font: "font", style: "stylesheet", script: "script" };

// Every stylesheet, script and font a built page or stylesheet asks for, as
// "kind url", with the page or file that asks.
function loaded(files) {
  const found = new Map();
  const add = (key, from) => found.has(key) || found.set(key, from);
  for (const [path, text] of Object.entries(files)) {
    if (path.endsWith(".html")) {
      for (const [tag] of text.matchAll(/<link\b[^>]*>/g)) {
        const rel = attr(tag, "rel") ?? "";
        const href = attr(tag, "href");
        if (/\bstylesheet\b/i.test(rel)) add(`stylesheet ${href}`, path);
        else if (/\bmodulepreload\b/i.test(rel)) add(`script ${href}`, path);
        else if (/\bpreload\b/i.test(rel)) add(`${PRELOAD[(attr(tag, "as") ?? "").toLowerCase()] ?? "other"} ${href}`, path);
      }
      for (const [tag] of text.matchAll(/<script\b[^>]*>/g)) {
        const src = attr(tag, "src");
        if (src !== undefined) add(`script ${src}`, path);
      }
    }
    // Stylesheets, and the <style> blocks of pages: fonts and imports.
    for (const [, url] of text.matchAll(/url\(\s*["']?([^"')]+\.(?:woff2?|ttf|otf))\b/g)) add(`font ${url}`, path);
    for (const [, url] of text.matchAll(/@import\s+(?:url\()?\s*["']?([^"');\s]+)/g)) add(`stylesheet ${url}`, path);
  }
  return found;
}

test("no stylesheet, script or font is loaded from another host; sky.css and sky.js are the only additions to main's list", async () => {
  const found = loaded(await site());
  const foreign = [...found].filter(([key]) => !/^\w+ \/(?!\/)/.test(key)).map(([key, from]) => `${key} (${from})`);
  assert.deepEqual(foreign, [], "every stylesheet, script and font comes from this site, by a path from its root");
  const expected = new Set([...MAIN.map((key) => MOVED.get(key) ?? key), ...ADDED]);
  const extra = [...found.keys()].filter((key) => !expected.has(key)).map((key) => `${key} (${found.get(key)})`);
  assert.deepEqual(extra, [], "only sky.css and sky.js are new");
  // Both additions are really loaded, by some page.
  for (const key of ADDED) assert.ok(found.has(key), `${key} is loaded`);
});

test("the census of loaded files reads any quoting and names a preload by what it fetches", () => {
  const html = [
    `<script src='/a.js'></script>`,
    `<script defer src=/b.js></script>`,
    `<script type="module" src="/c.js"></script>`,
    `<script>inline()</script>`,
    `<link rel=preload as=style href=/d.css>`,
    `<link rel='preload' as='font' href='/e.woff2' crossorigin>`,
    `<link rel="modulepreload" href="/f.js">`,
    `<link rel=stylesheet href=/g.css>`,
  ].join("\n");
  assert.deepEqual([...loaded({ "x.html": html }).keys()].sort(), [
    "font /e.woff2", "script /a.js", "script /b.js", "script /c.js", "script /f.js", "stylesheet /d.css", "stylesheet /g.css",
  ]);
});
