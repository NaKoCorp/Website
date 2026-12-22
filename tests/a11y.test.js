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
      for (const p of ["en/transparency", "fr/transparence", "", "fr"]) pages[p] = await readFile(join(out, p, "index.html"), "utf8");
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

// When the last of an `animation` shorthand's animations ends, in seconds:
// the largest delay + duration × iterations.
function animationEnd(value) {
  return Math.max(...value.split(",").map((one) => {
    const times = [...one.matchAll(/(?<![\w-])([\d.]+)(m?s)\b/g)].map(([, n, unit]) => Number(n) / (unit === "ms" ? 1000 : 1));
    const iterations = Number(/\s(\d+)(?:\s|$)/.exec(one.replace(/cubic-bezier\([^)]*\)/g, ""))?.[1] ?? 1);
    const [duration = 0, delay = 0] = times;
    return delay + duration * iterations;
  }));
}

test("the packet that travels in a diagram stops within five seconds, and waits until its figure is in view", async () => {
  const css = await readFile("src/assets/blog/blog.css", "utf8");
  const motion = block(css, "@media (prefers-reduced-motion: no-preference) {");
  const packet = /animation:\s*([^;]+);/.exec(rulesFor(motion, ".diagram-packet"))?.[1];
  assert.ok(packet, "the packet's animation");
  assert.ok(animationEnd(packet) <= 5, `the packet moves for ${animationEnd(packet)} s; more than 5 s needs a way to pause it`);
  assert.match(rulesFor(motion, ".prose figure.will-reveal:not(.in) .diagram-packet"), /animation-play-state:\s*paused/);
  // The measure reads what it should: three trips of 6 s were 18.8 s.
  assert.equal(animationEnd("travel 6s cubic-bezier(.45, 0, .25, 1) 3, packet-rest .8s ease-out 18s"), 18.8);
});

test("the French home page says its technical lines in French, and marks the English names it keeps", async () => {
  const lines = (html) => [...html.matchAll(/<div class="tech">([\s\S]*?)<\/div>/g)].map((m) => m[1]);
  const en = lines(await page(""));
  const fr = lines(await page("fr"));
  assert.equal(fr.length, 6);
  assert.equal(en.length, fr.length);
  // English words the French page used to show as they were.
  for (const line of fr) assert.doesNotMatch(line.replace(/<span lang="en">[^<]*<\/span>/g, ""), /\b(planned|persistent|outbox|hop limit|expiry|resumable|fetch|wake-up|proof of work|double ratchet)\b/i, line);
  assert.ok(fr.some((line) => /<span lang="en">/.test(line)), "an English name kept in French is marked");
  assert.ok(en.some((line) => /planned/.test(line)), "the English page keeps its words");
});

test("the header's row never runs past the screen: it wraps, and draws in where large text leaves under 15em", async () => {
  const css = await readFile("src/assets/blog/chrome.css", "utf8");
  // Whatever the text size and however the browser applies it, the row
  // wraps rather than scroll the page sideways.
  assert.match(rulesFor(css, ".site-nav .nav-inner"), /flex-wrap:\s*wrap/);
  // With the text at 200 % on a 320px screen (10em) and the 44px theme
  // switch of a touch screen, the gaps and the Menu button's padding draw in,
  // so the row keeps one line (measured in Chromium: 284px of 288).
  const tight = block(css, "@media (width < 15em) {");
  assert.match(rulesFor(tight, ".site-nav .nav-right"), /column-gap:\s*4px/);
  assert.match(rulesFor(tight, ".site-nav .nav-inner"), /column-gap:\s*4px/);
  assert.match(rulesFor(tight, ".site-nav .menu-button"), /padding:\s*0 4px/);
  assert.match(rulesFor(tight, ".site-nav .lang-switch"), /gap:\s*2px/);
});
