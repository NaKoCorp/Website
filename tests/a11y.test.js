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
  const docs = await readFile("src/assets/docs/docs.css", "utf8");
  // The release note's changes (inline Markdown, links included) and the
  // network page's notes ("the raw data: nodes.json").
  // A meta line is mono from end to end, so its links (an article's tags,
  // RSS and Atom on the blog index, "Edit on GitHub" on a docs page) are not
  // set apart by their face either: they take the underline at rest too.
  for (const [css, selector] of [[blog, ".release-note li a"], [network, ".net-note a"], [blog, ".article-meta a.tag"], [blog, ".index-meta a"], [docs, ".docs-meta a"]]) {
    const rules = rulesFor(css, selector);
    assert.match(rules, /text-decoration(-line)?: underline/, selector);
    assert.doesNotMatch(rules, /text-decoration-color:\s*transparent/, selector);
  }
  // "Edit on GitHub": the arrow follows its words across the link's gap, not
  // a space the underline would run under.
  // The link is not a flex container (its words wrap like text); its last
  // word and the arrow share a box that does not break, the arrow 4px after
  // the word by a margin, never alone on a line.
  const docsPage = await readFile("src/docs/page.njk", "utf8");
  assert.match(docsPage, /<span class="link-end">\{\{ editLast \}\}\{% icon "arrow", 12, "control" %\}<\/span><\/a>/);
  assert.doesNotMatch(rulesFor(docs, ".docs-meta a"), /display:\s*(inline-)?flex|gap:/);
  assert.match(rulesFor(docs, ".docs-meta .link-end"), /white-space:\s*nowrap/);
  assert.match(rulesFor(docs, ".docs-meta .link-end .icon"), /margin-inline-start:\s*4px/);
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
  const names = {
    "en/transparency": { "app-stores": "App stores", infrastructure: "Relay servers", sep: ";" },
    "fr/transparence": { "app-stores": "Boutiques d’applications", infrastructure: "Serveurs relais", sep: "\u00a0;" },
  };
  for (const path of Object.keys(names)) {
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
      // Each part names its own category, and each but the last ends with a
      // separator a reader sees and a screen reader reads.
      const parts = [...split.matchAll(/<span class="spend-part" data-category="([^"]+)">([\s\S]*?)<\/span>(?=\s*(?:<span class="spend-part"|$))/g)];
      assert.equal(parts.length, words.length, `${path}: one part per category`);
      parts.forEach(([, category, text], i) => {
        const words_ = text.replace(/<[^>]+>/g, "");
        assert.ok(names[path][category], `${path}: ${category} has a name`);
        assert.ok(words_.startsWith(names[path][category] + " "), `${path}: ${category} said by its own name, got "${words_}"`);
        if (i < parts.length - 1) assert.ok(words_.endsWith(names[path].sep), `${path}: ${category} ends with its separator`);
        else assert.ok(!words_.endsWith(names[path].sep.trim()), `${path}: the last part ends the line`);
      });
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

test("the packet that travels in a diagram stops within five seconds, and waits until its path is in view", async () => {
  const css = await readFile("src/assets/blog/blog.css", "utf8");
  const motion = block(css, "@media (prefers-reduced-motion: no-preference) {");
  const packet = /animation:\s*([^;]+);/.exec(rulesFor(motion, ".diagram-packet"))?.[1];
  assert.ok(packet, "the packet's animation");
  assert.ok(animationEnd(packet) <= 5, `the packet moves for ${animationEnd(packet)} s; more than 5 s needs a way to pause it`);
  assert.match(rulesFor(motion, ".prose figure.will-reveal:not(.trip) .diagram-packet"), /animation-play-state:\s*paused/);
  // blog.js adds .trip once half the figure shows: the path's lowest point
  // is 41 to 46 % down the figure from 320 to 1280px.
  const js = await readFile("src/assets/blog/blog.js", "utf8");
  assert.match(js, /classList\.add\("trip"\)[\s\S]*?threshold: 0\.5 \}/);
  assert.match(js, /if \(f\.querySelector\("\.diagram-packet"\)\) trip\.observe\(f\);/);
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

test("the home page's terminal speaks the page's language in its comments; the commands stay as typed", async () => {
  const comments = (html) => [...(/<div class="term[^"]*">[\s\S]*?<pre>([\s\S]*?)<\/pre>/.exec(html)?.[1] ?? "").matchAll(/<span class="c">([^<]*)<\/span>/g)].map((m) => m[1]);
  const en = comments(await page(""));
  const fr = comments(await page("fr"));
  assert.equal(en.length, 3);
  assert.equal(fr.length, en.length);
  assert.deepEqual(en, ["# build the relay", "# create its key and database, then start it", "# meanwhile, on a laptop: the CLI client"]);
  for (const line of fr) assert.doesNotMatch(line, /\b(build|create|start|meanwhile|laptop|the)\b/, line);
  // The terminal is 464px wide inside at 1280px, 59 characters of its mono
  // face (7.8px each, measured in Chromium): a comment fits it whole there,
  // as the English ones do, rather than be cut inside the scroll area.
  for (const line of [...en, ...fr]) assert.ok(line.replace(/&nbsp;|\u00a0/g, " ").length <= 56, `${line}: wider than the terminal at 1280px`);
  const commands = (html) => (/<div class="term[^"]*">[\s\S]*?<pre>([\s\S]*?)<\/pre>/.exec(html)?.[1] ?? "").replace(/<span class="c">[^<]*<\/span>/g, "");
  assert.equal(commands(await page("fr")), commands(await page("")));
});

test("the header keeps one row at large text: its widths are asked of itself in em, and the scroll padding follows its height", async () => {
  const css = await readFile("src/assets/blog/chrome.css", "utf8");
  // The header is a query container: a container query in em reads the
  // header's own text size, so the browser's text-size setting and a larger
  // root size alike keep the Menu button longer and draw the row in sooner
  // (a media query in em follows the setting only, a media query in px
  // neither). Measured in Chromium with both at 200 %, fine pointer and
  // touch, 320 to 1280px, home, blog, article and docs, EN and FR: one row,
  // 69px, everywhere.
  assert.match(rulesFor(css, ".site-nav"), /container:\s*site-nav \/ inline-size/);
  const queries = [...css.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/@(media|container)([^{]*)\{/g)].map((m) => [m[1], m[2].trim()]);
  const sizes = queries.filter(([, q]) => /width/.test(q));
  const nav = sizes.filter(([kind, q]) => kind === "container" && q.startsWith("site-nav"));
  for (const [, q] of nav) assert.match(q, /^site-nav \(width [<>]=? [\d.]+em\)$/, q);
  for (const em of ["67.5625em", "45em", "25em", "15em"]) assert.ok(nav.some(([, q]) => q.includes(em)), em);
  // No width media query is left for the header's rules.
  for (const m of css.matchAll(/@media[^{]*width[^{]*\{/g)) assert.doesNotMatch(block(css, m[0]), /\.site-nav/, m[0]);
  // Under 15em the gaps and the Menu button draw in, so the row fits at
  // 320px with the text at 200 % and the 44px theme switch of a touch screen.
  const tight = block(css, "@container site-nav (width < 15em) {");
  assert.match(rulesFor(tight, ".site-nav .nav-right"), /column-gap:\s*4px/);
  assert.match(rulesFor(tight, ".site-nav .nav-inner"), /column-gap:\s*4px/);
  assert.match(rulesFor(tight, ".site-nav .menu-button"), /padding:\s*0 4px/);
  assert.match(rulesFor(tight, ".site-nav .lang-switch"), /gap:\s*2px/);
  // Beyond what the queries plan for, the row wraps rather than scroll
  // sideways, and the page's scroll padding is the header's real height.
  assert.match(rulesFor(css, ".site-nav .nav-inner"), /flex-wrap:\s*wrap/);
  const nav_ = await readFile("src/_includes/partials/nav.njk", "utf8");
  assert.match(nav_, /new ResizeObserver\(function \(\) \{ document\.documentElement\.style\.setProperty\("--site-nav-h", h\.offsetHeight \+ "px"\)/);
  const blog = await readFile("src/assets/blog/blog.css", "utf8");
  assert.match(rulesFor(blog, "html"), /scroll-padding-top:\s*calc\(var\(--site-nav-h, 69px\) \+ 16px\)/);
  const docs = await readFile("src/assets/docs/docs.css", "utf8");
  assert.match(docs, /--docs-nav-h:\s*var\(--site-nav-h, 69px\)/);
  assert.match(docs, /html:has\(\.docs-bar\) \{ scroll-padding-top: calc\(var\(--docs-top\) \+ 16px\); \}/);
});
