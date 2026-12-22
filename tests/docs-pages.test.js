import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { cp, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { withSite } from "./helpers/site.js";

const SITE = "https://www.nakocorp.com";

/** Builds src/ with BARKING_DOCS_DIR set to `dir`, then calls `fn(out)`. */
async function buildWithDocs(dir, fn) {
  const previous = process.env.BARKING_DOCS_DIR;
  process.env.BARKING_DOCS_DIR = dir;
  try {
    await withSite({}, fn);
  } finally {
    if (previous === undefined) delete process.env.BARKING_DOCS_DIR;
    else process.env.BARKING_DOCS_DIR = previous;
  }
}

// One build with the fixture, shared by the tests below.
let built;
function site() {
  built ??= new Promise((resolve, reject) => {
    buildWithDocs("tests/fixtures/docs", async (out) => {
      const files = {};
      const read = async (p) => (files[p] ??= await readFile(join(out, p, "index.html"), "utf8"));
      const exists = (p) => existsSync(join(out, p, "index.html"));
      for (const p of [
        "en/docs/cli/sync", "en/docs/0.11/cli/sync", "fr/docs/cli/sync", "fr/docs/cli",
        "en/docs/0.10/cli", "en/docs", "en/docs/0.10", "fr/docs", "en/blog",
      ]) {
        if (exists(p)) await read(p);
      }
      files.sitemap = await readFile(join(out, "sitemap.xml"), "utf8");
      files.missing = ["en/docs/0.10/cli/sync"].filter(exists);
      files.assets = ["docs-assets/0.11/screens/x-light.png", "docs-assets/0.11/screens/x-dark.png"].filter((p) =>
        existsSync(join(out, p)),
      );
      resolve(files);
    }).catch(reject);
  });
  return built;
}

const head = (html) => html.slice(html.indexOf("<head>"), html.indexOf("</head>"));
const versionMenu = (html) => /<details class="docs-version"[\s\S]*?<\/details>/.exec(html)?.[0] ?? "";

test("pages are written for the latest release, each version, both languages, and homes", async () => {
  const f = await site();
  for (const p of ["en/docs/cli/sync", "en/docs/0.11/cli/sync", "fr/docs/cli", "en/docs/0.10/cli", "en/docs", "en/docs/0.10"]) {
    assert.ok(f[p], `missing ${p}/index.html`);
  }
  assert.deepEqual(f.missing, [], "0.10 has no sync page");
});

test("the versioned copy of a latest page is canonical to the unversioned URL", async () => {
  const f = await site();
  assert.match(head(f["en/docs/0.11/cli/sync"]), new RegExp(`<link rel="canonical" href="${SITE}/en/docs/cli/sync/">`));
  assert.match(head(f["en/docs/cli/sync"]), new RegExp(`<link rel="canonical" href="${SITE}/en/docs/cli/sync/">`));
  assert.doesNotMatch(head(f["en/docs/cli/sync"]), /noindex/);
});

test("an old version is noindex with a banner linking the latest page", async () => {
  const f = await site();
  const html = f["en/docs/0.10/cli"];
  assert.match(head(html), /<meta name="robots" content="noindex">/);
  assert.match(html, /class="docs-old"[\s\S]*?You are reading the documentation of Barking 0\.10\.4\. The current version is 0\.11\.2\.[\s\S]*?href="\/en\/docs\/cli\/"/);
  assert.doesNotMatch(f["en/docs/cli/sync"], /class="docs-old"/);
});

test("the version menu links the same page, or the home of a version without it", async () => {
  const f = await site();
  const menu = versionMenu(f["en/docs/cli/sync"]);
  assert.match(menu, /<summary>/);
  assert.match(menu, /href="\/en\/docs\/0\.10\/"/);
  assert.match(menu, /href="\/en\/docs\/cli\/sync\/" aria-current="page"/);
  assert.match(menu, /latest/);
  assert.match(versionMenu(f["en/docs/0.10/cli"]), /href="\/en\/docs\/cli\/"/);
});

test("a French page declares its language and its English twin", async () => {
  const f = await site();
  const html = f["fr/docs/cli/sync"];
  assert.match(html, /<html lang="fr"/);
  assert.match(head(html), new RegExp(`<link rel="alternate" hreflang="en" href="${SITE}/en/docs/cli/sync/">`));
  assert.match(head(html), new RegExp(`<link rel="alternate" hreflang="fr" href="${SITE}/fr/docs/cli/sync/">`));
  assert.match(html, /class="lang-switch"[\s\S]*?href="\/en\/docs\/cli\/sync\/"/);
  // One language switch, the site nav's: none in the docs bar.
  assert.equal((html.match(/class="lang-switch"/g) || []).length, 1);
  const start = html.indexOf('<div class="docs-bar">');
  assert.ok(start > 0, "docs bar");
  const bar = html.slice(start, html.indexOf("\n</div>", start));
  assert.match(bar, /class="docs-crumbs"/);
  assert.doesNotMatch(bar, /lang-switch/);
  assert.match(html, /Synchronisation/);
});

// On a phone, in French or at large text, the path is wider than the room
// beside the version switch: it wraps rather than run into itself or under
// the switch, the current page's name whole or on several lines, never cut;
// when even the shortest path cannot sit beside the switch, the switch goes
// to a line of its own, on the right. The bar is then taller than one line,
// so the docs bar says its height to the offsets under it.
test("the docs path wraps, never cut or under the version switch, and the bar says its height", async () => {
  const css = (await readFile("src/assets/docs/docs.css", "utf8")).replace(/\/\*[\s\S]*?\*\//g, "");
  const rule = (sel) => {
    const m = new RegExp(`(?:^|\\n)${sel.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} \\{([^}]*)\\}`).exec(css);
    assert.ok(m, sel);
    return m[1];
  };
  const crumbs = css.match(/[^{}]*\.docs-crumbs[^{}]*\{[^}]*\}/g).join("\n");
  assert.doesNotMatch(crumbs, /text-overflow|overflow: hidden/, "the path is never cut");
  assert.match(rule(".docs-crumbs ol"), /flex-wrap: wrap;/);
  assert.doesNotMatch(rule(".docs-crumbs ol"), /white-space: nowrap/);
  // A step of the path never shrinks under its word; the current page wraps.
  assert.match(rule(".docs-crumbs a"), /white-space: nowrap;/);
  assert.match(rule(".docs-crumbs [aria-current]"), /overflow-wrap: anywhere;/);
  assert.match(rule(".docs-bar-inner"), /flex-wrap: wrap;/);
  assert.match(rule(".docs-crumbs"), /flex: 1 1 \d+em;/);
  assert.match(rule(".docs-bar-right"), /margin-inline-start: auto;/);
  // The bar's height, measured, for the sticky offsets and the scroll padding.
  const bar = await readFile("src/_includes/partials/docs-bar.njk", "utf8");
  assert.match(bar, /new ResizeObserver\(function \(\) \{ document\.documentElement\.style\.setProperty\("--docs-bar-h", b\.offsetHeight \+ "px"\); \}\)\.observe\(b\);/);
  assert.match(css, /--docs-bar-h: 49px;/, "without a script, one line");
});

// With large text on a phone the path wraps over two or three lines, and the
// site nav and the docs bar stuck together took a third of a 320 x 640
// screen. Where the screen is under 20em wide or high (320px at the default
// text size, so a phone with its text at 200 %), the bar stays at the top of
// the page and scrolls away with it; the site nav alone sticks, and the
// scroll padding counts it alone. Elsewhere nothing changes.
test("on a screen small for its text the docs bar scrolls away, and the scroll padding no longer counts it", async () => {
  const css = (await readFile("src/assets/docs/docs.css", "utf8")).replace(/\/\*[\s\S]*?\*\//g, "");
  const blocks = [...css.matchAll(/@media ([^{]+)\{((?:[^{}]*\{[^}]*\})*)\s*\}/g)].map((m) => ({ query: m[1].trim(), body: m[2] }));
  const small = blocks.filter((b) => b.query === "(width < 20em) or (height < 20em)").map((b) => b.body).join("\n");
  assert.match(small, /\.docs-bar \{[^}]*position: relative;[^}]*top: auto;/, "the docs bar still sticks on a screen small for its text");
  assert.match(small, /:root \{[^}]*--docs-top: var\(--docs-nav-h\);/, "the scroll padding still counts a bar that no longer sticks");
  // The bar is sticky everywhere else, under the site nav.
  assert.match(css, /(?:^|\n)\.docs-bar \{[^}]*position: sticky;[^}]*top: var\(--docs-nav-h\);/);
  for (const b of blocks) {
    if (b.query === "(width < 20em) or (height < 20em)") continue;
    assert.doesNotMatch(b.body, /(?:^|\})\s*\.docs-bar \{[^}]*position:/, `${b.query}: the bar's position changes under another query`);
  }
  // The scroll padding is the stuck height: the nav and the bar, or the nav alone.
  assert.match(css, /html:has\(\.docs-bar\) \{ scroll-padding-top: calc\(var\(--docs-top\) \+ 16px\); \}/);
});

// The open version list hangs from the right of its switch, which sits on
// the right gutter. At 11rem it ran 88px off the left edge of a 280px screen
// with large text (48px at 320px): it is never wider than the screen between
// its gutters, so it stays inside it, anchored where it was.
test("the open version list is never wider than the screen between its gutters", async () => {
  const css = (await readFile("src/assets/docs/docs.css", "utf8")).replace(/\/\*[\s\S]*?\*\//g, "");
  const list = /(?:^|\n)\.docs-version ul \{([^}]*)\}/.exec(css)?.[1] ?? "";
  assert.match(list, /right: 0;/);
  assert.match(list, /min-width: min\(11rem, 100vw - 2 \* var\(--gutter-mobile\)\);/, "the list is at least 11rem even on a screen narrower than that");
  assert.match(list, /max-width: calc\(100vw - 2 \* var\(--gutter-mobile\)\);/, "the list can be wider than the screen");
});

test("a page has its sidebar, body, on-this-page list, meta line and prev link", async () => {
  const f = await site();
  const html = f["en/docs/cli/sync"];
  assert.match(html, /class="docs-sidebar"[\s\S]*?href="\/en\/docs\/cli\/sync\/" aria-current="page"/);
  // Its word, then the chevron pixel icon.
  assert.match(html, /<details class="docs-section">\s*<summary>Getting started<svg class="icon"[^>]* width="12" height="12"[^>]*>[\s\S]*?<\/svg><\/summary>/);
  assert.match(html, /The sync command pulls new messages\./);
  assert.match(html, /class="docs-onpage"[\s\S]*?href="#syncing"/);
  assert.match(html, /Barking 0\.11\.2/);
  assert.match(html, /href="https:\/\/github\.com\/NaKoCorp\/Barking\/blob\/main\/docs\/en\/cli\/sync\.md"/);
  assert.match(f["en/docs/0.10/cli"], /href="https:\/\/github\.com\/NaKoCorp\/Barking\/blob\/v0\.10\.4\/docs\/en\/cli\/index\.md"/);
  assert.match(html, /rel="prev" href="\/en\/docs\/cli\/"|href="\/en\/docs\/cli\/" rel="prev"/);
  assert.match(head(html), /<link rel="stylesheet" href="\/assets\/docs\/docs\.css">/);
  assert.match(head(html), /<script src="\/assets\/docs\/docs\.js" defer/);
});

test("the docs home shows the release in the docs bar only, task cards and the start row", async () => {
  const f = await site();
  const html = f["en/docs"];
  assert.match(html, /\/\/ docs/);
  assert.match(html, /<h1[^>]*>Barking documentation<\/h1>/);
  assert.match(versionMenu(html), /0\.11/);
  // No second release label under the H1.
  assert.doesNotMatch(html, /docs-release/);
  const header = /<header class="docs-head">[\s\S]*?<\/header>/.exec(html)?.[0] ?? "";
  assert.ok(header);
  assert.doesNotMatch(header, /0\.11/);
  assert.match(html, /class="docs-card"[\s\S]*?href="\/en\/docs\/cli\/sync\/"/);
  assert.match(html, /class="docs-more"[\s\S]*?href="\/en\/docs\/start\/"/);
  assert.match(f["en/docs/0.10"], /class="docs-old"/);
  assert.match(head(f["en/docs/0.10"]), /noindex/);
});

test("the docs sidebar is named apart from the site nav", async () => {
  const html = (await site())["en/docs/cli/sync"];
  const siteNav = /<nav class="nav-links" aria-label="([^"]*)"/.exec(html)?.[1];
  const sidebar = /<nav class="docs-sidebar" aria-label="([^"]*)"/.exec(html)?.[1];
  assert.ok(siteNav && sidebar);
  assert.notEqual(sidebar, siteNav);
});

test("the nav links the docs", async () => {
  const f = await site();
  assert.match(f["en/blog"], /class="nav-links"[\s\S]*?href="\/en\/docs\/"[\s\S]*?href="\/en\/blog\/"/);
});

test("the sitemap lists the latest unversioned docs URLs only", async () => {
  const { sitemap } = await site();
  assert.match(sitemap, new RegExp(`<loc>${SITE}/en/docs/cli/sync/</loc>`));
  assert.match(sitemap, new RegExp(`<loc>${SITE}/fr/docs/</loc>`));
  assert.doesNotMatch(sitemap, /\/0\.10\//);
  assert.doesNotMatch(sitemap, /\/0\.11\//);
});

test("without docs there are no docs pages and no Docs link", async () => {
  const empty = await mkdtemp(join(tmpdir(), "no-docs-"));
  try {
    await buildWithDocs(empty, async (out) => {
      assert.equal(existsSync(join(out, "en/docs")), false);
      const blog = await readFile(join(out, "en/blog/index.html"), "utf8");
      assert.doesNotMatch(blog, /href="\/en\/docs\//);
    });
  } finally {
    await rm(empty, { recursive: true, force: true });
  }
});

test("with a single version, the docs bar names the release instead of a menu", async () => {
  const dir = await mkdtemp(join(tmpdir(), "one-version-"));
  try {
    await cp("tests/fixtures/docs/0.11", join(dir, "0.11"), { recursive: true });
    await buildWithDocs(dir, async (out) => {
      for (const p of ["en/docs", "en/docs/cli/sync", "fr/docs/cli"]) {
        const html = await readFile(join(out, p, "index.html"), "utf8");
        assert.doesNotMatch(html, /class="docs-version"/, p);
        assert.match(html, /<span class="docs-version-single">Barking 0\.11\.2<\/span>/, p);
      }
      // On the home, that is the one place the release is named.
      const home = await readFile(join(out, "en/docs/index.html"), "utf8");
      const body = home.slice(home.indexOf("<body"));
      assert.equal((body.match(/Barking 0\.11\.2/g) || []).length, 1);
    });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("the docs stylesheet and script exist, and the stylesheet honours reduced motion", async () => {
  const css = await readFile("src/assets/docs/docs.css", "utf8");
  const js = await readFile("src/assets/docs/docs.js", "utf8");
  assert.match(css, /prefers-reduced-motion/);
  assert.match(css, /grid-template-columns:\s*16rem minmax\(0, 70ch\) 14rem/);
  assert.match(js, /clipboard/);
  assert.match(js, /IntersectionObserver/);
  // Sticky lists: top offset + their 4px focus-ring padding = 20px under the bar.
  for (const list of ["docs-sidebar", "docs-onpage"]) {
    const rule = new RegExp(`\\.${list} \\{[^}]*top: calc\\(var\\(--docs-top\\) \\+ 16px\\);[^}]*padding: 4px 6px`).exec(css);
    assert.ok(rule, list);
  }
  // The docs bar insets its controls with longhand padding (8px each side).
  assert.match(css, /\.docs-bar-inner \{[^}]*min-height: 48px; padding-top: 8px; padding-bottom: 8px;/);
});

test("figures: no dead tab stop, a hold docs.js lifts, every step on paper", async () => {
  const css = await readFile("src/assets/docs/docs.css", "utf8");
  const js = await readFile("src/assets/docs/docs.js", "utf8");
  const f = await site();
  // A figure is a tab stop only while it scrolls (docs.js), never in the HTML.
  for (const html of Object.values(f)) {
    if (typeof html === "string") assert.doesNotMatch(html, /<figure[^>]*tabindex/);
  }
  // Figures, tables and code blocks: a tab stop only while they scroll,
  // then a region named by the heading above (tables and code).
  assert.match(js, /if \(scrollable\) \{\s*f\.setAttribute\("tabindex", "0"\);\s*if \(label\) \{ f\.setAttribute\("role", "region"\); f\.setAttribute\("aria-label", label\); \}/);
  assert.match(js, /\} else \{\s*f\.removeAttribute\("tabindex"\);/);
  assert.match(js, /querySelectorAll\("\.docs-figure, \.prose \.docs-table, \.prose pre"\)/);
  // A long inline path breaks rather than widen a phone's page.
  assert.match(css, /\.docs-main \.prose :is\(p, li\) code \{ overflow-wrap: break-word; \}/);
  // The hold on animated steps is set inline, lifted by docs.js once the
  // reveal is set up (before anything else it does), or after 3 seconds.
  assert.match(f["en/docs/cli/sync"], /<script>\(function \(r\) \{ r\.classList\.add\("docs-wait"\); setTimeout\(function \(\) \{ r\.classList\.remove\("docs-wait"\); \}, 3000\);/);
  const lift = js.indexOf('root.classList.remove("docs-wait")');
  assert.ok(lift > 0 && lift < js.indexOf("navigator.clipboard") && lift < js.indexOf("new MutationObserver"));
  assert.doesNotMatch(css, /\.js \.docs-figure/);
  // Printed, a figure shows whole with every step.
  const print = /@media print \{([\s\S]*?)\n\}/.exec(css)?.[1] ?? "";
  assert.match(print, /\.docs-figure \{[^}]*opacity: 1 !important;[^}]*overflow: visible !important/);
  assert.match(print, /\.docs-anim :is\(\.a-in, \.a-tok\) \{ animation: none !important; \}/);
  assert.match(print, /\.docs-anim \.a-in \{ opacity: 1 !important; \}/);
});

test("each version's docs/assets is copied under /docs-assets/<id>/", async () => {
  const f = await site();
  assert.deepEqual(f.assets, ["docs-assets/0.11/screens/x-light.png", "docs-assets/0.11/screens/x-dark.png"]);
  assert.match(
    f["en/docs/cli/sync"],
    /<picture><source data-theme-dark(?:="")? srcset="\/docs-assets\/0\.11\/screens\/x-dark\.png"[^>]*><img src="\/docs-assets\/0\.11\/screens\/x-light\.png"/,
  );
});

test("a page carries the copy labels, steps and callouts the script and styles use", async () => {
  const f = await site();
  const html = f["en/docs/cli/sync"];
  assert.match(html, /data-copy-label="Copy" data-copied-label="Copied" data-copy-name="Copy command" data-copy-failed-label="Copy failed"/);
  assert.match(f["fr/docs/cli/sync"], /data-copy-label="Copier" data-copied-label="Copié" data-copy-name="Copier la commande" data-copy-failed-label="Échec de la copie"/);
  assert.match(html, /<ol class="steps" role="list">/);
  assert.match(html, /<div class="code-block" data-copy(?:="")?><div class="code-head">/);
  assert.match(html, /<aside class="callout callout-warning">/);
  // docs.js puts the copy button's icons beside its word, from the page.
  for (const name of ["copy", "done"])
    assert.match(html, new RegExp(`<template data-copy-icon="${name}"><svg class="icon"[^>]* width="12" height="12"[^>]*>[\\s\\S]*?</svg></template>`), name);
});

test("the sidebar and on-this-page list, written twice, repeat no id", async () => {
  for (const html of Object.values(await site())) {
    if (typeof html !== "string" || !html.includes("docs-bar")) continue;
    const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);
    const dupes = ids.filter((id, i) => ids.indexOf(id) !== i);
    assert.deepEqual(dupes, []);
  }
});

test("a figure comment renders its figure, in the page's language, revealed by docs.js", async () => {
  const f = await site();
  const en = /<figure class="docs-figure" aria-labelledby="sync-cycle-title">[\s\S]*?<\/figure>/.exec(f["en/docs/cli/sync"])?.[0] ?? "";
  const fr = /<figure class="docs-figure" aria-labelledby="sync-cycle-title">[\s\S]*?<\/figure>/.exec(f["fr/docs/cli/sync"])?.[0] ?? "";
  assert.match(en, /<svg class="diagram docs-anim diagram-wide"[^>]*aria-labelledby="sync-cycle-title sync-cycle-desc"[\s\S]*<svg class="diagram docs-anim diagram-narrow"/);
  assert.match(en, /<title id="sync-cycle-title">One sync with the relays<\/title>/);
  assert.match(fr, /<title id="sync-cycle-title">Une synchronisation avec les relais<\/title>/);
  assert.doesNotMatch(f["en/docs/cli/sync"], /<!--\s*figure/);
});

test("the docs home holds one live scene, named and described in the page's language, with its key", async () => {
  const f = await site();
  const expected = {
    "en/docs": { lang: "en", title: "No centre", key: "Key", pause: "Pause: No centre" },
    "fr/docs": { lang: "fr", title: "Pas de centre", key: "Légende", pause: "Pause\u00a0: Pas de centre" },
    "en/docs/0.10": { lang: "en", title: "No centre", key: "Key", pause: "Pause: No centre" },
  };
  for (const [p, want] of Object.entries(expected)) {
    const html = f[p];
    assert.equal(html.match(/<figure class="sky-figure"/g)?.length, 1, `${p}: one live scene`);
    const figure = /<figure class="sky-figure"[\s\S]*?<\/ul>\s*<\/figure>/.exec(html)?.[0] ?? "";
    assert.match(figure, new RegExp(`^<figure class="sky-figure" data-sky="no-centre-${want.lang}" data-cycle="\\d+" data-pause-label="${want.pause}"[^>]* lang="${want.lang}">`), p);
    // Each layout is one image named by its title and described.
    const images = figure.match(/<svg [^>]*role="img"[^>]*>/g) ?? [];
    assert.ok(images.length > 0, p);
    for (const svg of images) {
      const id = /aria-labelledby="([^"]+)"/.exec(svg)?.[1];
      const desc = /aria-describedby="([^"]+)"/.exec(svg)?.[1];
      assert.match(figure, new RegExp(`<title id="${id}">${want.title}</title>`), p);
      assert.match(figure, new RegExp(`<desc id="${desc}">[^<]{40,}</desc>`), p);
    }
    assert.match(figure, new RegExp(`<ul class="sky-key" role="list" aria-label="${want.key}">[\\s\\S]*?<li>`), p);
    // At the head: after the page's header, before the task cards.
    const at = html.indexOf('<figure class="sky-figure"');
    assert.ok(html.indexOf('<header class="docs-head">') < at && at < html.indexOf('class="docs-cards"'), p);
  }
});

test("the docs home shows the route figure where docs.js reveals figures", async () => {
  const f = await site();
  assert.match(f["en/docs"], /<figure class="docs-home-figure docs-figure" aria-labelledby="docs-route-title">\s*<svg class="diagram docs-anim"[^>]*aria-labelledby="docs-route-title/);
  assert.match(f["fr/docs"], /<title id="docs-route-title">Le trajet d’un message dans la documentation<\/title>/);
});

test("a docs page opens with a skip link to its content, in its language", async () => {
  const f = await site();
  for (const [p, label] of [
    ["en/docs/cli/sync", "Skip to content"],
    ["fr/docs/cli", "Aller au contenu"],
    ["en/docs", "Skip to content"],
  ]) {
    const html = f[p];
    const body = html.slice(html.indexOf("<body>"));
    // The first focusable element of the page.
    const first = /<(a|button|input|select|textarea|summary)\b[^>]*>/.exec(body)[0];
    assert.equal(first, '<a class="skip-link" href="#docs-content">', p);
    assert.ok(body.includes(`<a class="skip-link" href="#docs-content">${label}</a>`), p);
    assert.match(body, /<(article|div) class="docs-(main|home-main)" id="docs-content" tabindex="-1"/, p);
  }
  // Any other page skips to its <main>.
  assert.ok(f["en/blog"].includes('<a class="skip-link" href="#main">Skip to content</a>'));
  assert.match(f["en/blog"], /<main id="main" tabindex="-1">/);
  const css = await readFile("src/assets/blog/blog.css", "utf8");
  assert.match(css, /\.skip-link \{[\s\S]*?transform: translateY\(calc\(-100% - 16px\)\);/);
  assert.match(css, /\.skip-link:focus \{ transform: none; \}/);
});

test("an older release names itself in the title; the latest does not", async () => {
  const f = await site();
  assert.match(f["en/docs/0.10/cli"], /<title>[^<]* · Barking 0\.10 documentation<\/title>/);
  assert.match(f["en/docs/0.10"], /<title>Barking 0\.10 documentation · NakoCorp<\/title>/);
  assert.match(f["en/docs/cli/sync"], /<title>[^<]* · Barking documentation<\/title>/);
  assert.match(f["fr/docs/cli/sync"], /<title>[^<]* · Documentation de Barking<\/title>/);
});

test("the folded section tree is a nav landmark before the article; a section's own page is its Overview", async () => {
  const f = await site();
  const html = f["en/docs/cli/sync"];
  const top = html.indexOf('<nav class="docs-sections-top" aria-label="Documentation">');
  assert.ok(top > 0 && top < html.indexOf('<article class="docs-main"'));
  const sidebar = /<nav class="docs-sidebar"[\s\S]*?<\/nav>/.exec(html)[0];
  assert.match(sidebar, /<a href="\/en\/docs\/cli\/">Overview<\/a>/);
  assert.match(f["fr/docs/cli/sync"], /<a href="\/fr\/docs\/cli\/">Vue d’ensemble<\/a>/);
});

test("a screenshot carries its width and height", async () => {
  const f = await site();
  assert.match(f["en/docs/cli/sync"], /<img src="\/docs-assets\/0\.11\/screens\/x-light\.png" alt="[^"]*" width="60" height="130"/);
});

test("a screenshot in the docs keeps the prose rhythm above it, at every width", async () => {
  const docs = (await readFile("src/assets/docs/docs.css", "utf8")).replace(/\/\*[\s\S]*?\*\//g, "");
  const blog = await readFile("src/assets/blog/blog.css", "utf8");
  // The prose rhythm: the space between two blocks (after a callout, a
  // paragraph, a list or a code block), and the shorter one after a heading.
  const between = /\.prose > \* \+ \* \{ margin-top: ([^;]+); \}/.exec(blog)?.[1];
  const afterHeading = /\.prose h2 \+ \*, \.prose h3 \+ \* \{ margin-top: ([^;]+); \}/.exec(blog)?.[1];
  assert.ok(between && afterHeading, "blog.css keeps its prose rhythm");
  // The articles' own screenshot rule zeroes the figure's margins on a
  // narrow screen and outranks the rhythm, so the docs' rule states the top
  // margin itself, at every width, rather than inherit a zero.
  const own = /^\.docs-main \.prose figure\.shot \{([^}]*)\}/m.exec(docs)?.[1] ?? "";
  assert.match(own, new RegExp(`margin: ${between.replace(".", "\\.")} 0 0;`), `the screenshot's rule: ${own.trim()}`);
  assert.match(docs, new RegExp(`^\\.docs-main \\.prose :is\\(h2, h3\\) \\+ figure\\.shot \\{ margin-top: ${afterHeading.replace(".", "\\.")}; \\}`, "m"));
  // No query of the docs takes that top margin away again.
  for (const [, selector, body] of docs.matchAll(/([^{}]*figure\.shot[^{}]*)\{([^}]*)\}/g)) {
    if (/>\s*picture/.test(selector) || body === own) continue;
    assert.doesNotMatch(body, /(^|;)\s*margin(-top|-block-start|-block)?\s*:\s*0(;|\s*$)/, selector.trim());
  }
});

test("at large text the docs home takes one column, and its title breaks rather than scroll sideways", async () => {
  const css = await readFile("src/assets/docs/docs.css", "utf8");
  // In em, so that a larger default text size counts as a narrower window:
  // the main column never shrinks beside the route figure's 26rem.
  const query = [...css.matchAll(/@media \(max-width: 68\.75em\) \{([^}]*\}[^}]*\})\s*\}/g)].map((m) => m[1]).find((q) => q.includes(".docs-home")) ?? "";
  assert.match(query, /\.docs-home \{ grid-template-columns: minmax\(0, 1fr\); row-gap: 48px; \}/);
  assert.match(query, /\.docs-home-figure \{ position: static; max-width: 36rem; \}/);
  // The docs columns are in rem, so the queries that drop them are in em too.
  for (const m of css.matchAll(/@media \(max-width: ([^)]+)\) \{\s*\.docs-grid \{/g)) assert.match(m[1], /em$/, m[0]);
  assert.match(css, /\.docs-home \.docs-head h1 \{[^}]*overflow-wrap: break-word;[^}]*hyphens: auto;/);
});

test("Edit on GitHub keeps its arrow on the line of its last word: the two share a box that does not break", async () => {
  const f = await site();
  const edit = (html) => /<p class="docs-meta">[\s\S]*?<a href="https:\/\/github\.com[^"]*">([\s\S]*?)<\/a>/.exec(html)?.[1] ?? "";
  for (const [path, words] of [["en/docs/cli/sync", "Edit on"], ["fr/docs/cli/sync", "Modifier sur"]]) {
    const link = edit(f[path]);
    assert.ok(link.startsWith(`${words} <span class="link-end">GitHub<svg class="icon"`), `${path}: ${link.slice(0, 60)}`);
    assert.match(link, /aria-hidden="true"[\s\S]*<\/svg><\/span>$/, `${path}: the arrow, hidden, ends the box`);
  }
});
