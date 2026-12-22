import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { buildSite } from "./helpers/build.js";

// Accessibility rules a page keeps, checked in the stylesheets and templates
// that carry them.

// The declarations of every rule whose selector list holds `selector`
// (top level or inside a block), joined.
function rulesFor(css, selector) {
  const found = [];
  const rule = /([^{}]+)\{([^{}]*)\}/g;
  const text = css.replace(/\/\*[\s\S]*?\*\//g, "");
  for (let m; (m = rule.exec(text)); ) {
    const selectors = m[1].split(",").map((s) => s.trim());
    if (selectors.includes(selector)) found.push(m[2]);
  }
  return found.join(";");
}

test("a link inside a sentence outside the prose is underlined, not told by its colour alone", async () => {
  const blog = await readFile("src/assets/blog/blog.css", "utf8");
  const network = await readFile("src/assets/blog/network.css", "utf8");
  // The release note's changes (inline Markdown, links included) and the
  // network page's notes ("the raw data: nodes.json").
  for (const [css, selector] of [[blog, ".release-note li a"], [network, ".net-note a"]]) {
    assert.match(rulesFor(css, selector), /text-decoration(-line)?: underline/, selector);
  }
});

// The block of the first `@container`/`@media` rule that opens with `prelude`.
function block(css, prelude) {
  const at = css.indexOf(prelude);
  assert.ok(at >= 0, prelude);
  let depth = 0;
  for (let i = css.indexOf("{", at); i < css.length; i++) {
    if (css[i] === "{") depth++;
    else if (css[i] === "}" && --depth === 0) return css.slice(at, i + 1);
  }
  return css.slice(at);
}

test("the narrow ledger keeps its column headers for assistive technology: hidden from sight, not from the tree", async () => {
  const css = await readFile("src/assets/blog/blog.css", "utf8");
  const narrow = block(css, "@container (width < 560px) {");
  const thead = rulesFor(narrow, ".prose .ledger thead");
  assert.doesNotMatch(thead, /display:\s*none/, "display: none takes the headers out of the accessibility tree");
  // The same clip as .visually-hidden: off screen, 1px, still read.
  for (const decl of [/position:\s*absolute/, /clip-path:\s*inset\(50%\)|clip:\s*rect\(0,? 0,? 0,? 0\)/, /overflow:\s*hidden/]) assert.match(thead, decl);
});

// One build of src/, for the tests that read built pages.
let built;
function page(path) {
  built ??= (async () => {
    const out = await buildSite();
    try {
      const pages = {};
      for (const p of ["en/transparency", "fr/transparence"]) pages[p] = await readFile(join(out, p, "index.html"), "utf8");
      return pages;
    } finally {
      await rm(out, { recursive: true, force: true });
    }
  })();
  return built.then((pages) => pages[path]);
}

test("the spending chart says each month's split in words beside its bar, not only in the colours of the bar", async () => {
  for (const [path, names] of [["en/transparency", ["App stores", "Relay servers"]], ["fr/transparence", ["Boutiques d’applications", "Serveurs relais"]]]) {
    const html = await page(path);
    const months = [...html.matchAll(/<ol class="spend-months[^"]*">([\s\S]*?)<\/ol>/g)].flatMap(([, ol]) => ol.split("<li>").slice(1));
    assert.ok(months.length > 0, `${path}: the chart has months`);
    for (const month of months) {
      // The bar is a picture of the words below it, hidden from assistive technology.
      assert.match(month, /<span class="spend-bar" aria-hidden="true"/, path);
      const split = /<p class="spend-split">([\s\S]*?)<\/p>/.exec(month)?.[1];
      assert.ok(split, `${path}: each month says its split`);
      const segments = [...month.matchAll(/class="spend-seg[^"]*" data-category="([^"]+)"/g)].map((m) => m[1]);
      const words = [...split.matchAll(/data-category="([^"]+)"/g)].map((m) => m[1]);
      assert.deepEqual(words, segments, `${path}: the words name the segments in the bar's order`);
      assert.doesNotMatch(split, /visually-hidden/, `${path}: the split is visible`);
      for (const category of words) assert.ok(names.some((n) => split.includes(n)), `${path}: ${category} by its name`);
      assert.match(split, /€/, path);
    }
  }
});
