import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { withSite } from "./helpers/site.js";
import { labels } from "../lib/i18n.js";
import { scrollRegions } from "../lib/blog-data.js";
import { createDocsMarkdown, renderDocBody } from "../lib/docs-render.js";
import { urlFor } from "../lib/docs.js";

const SITE = "https://www.nakocorp.com";

// A published EN/FR pair about something other than Barking.
const plain = (title) =>
  `---\ntitle: ${title}\ndescription: d\ndate: 2026-01-01\ntranslationKey: plain\ntags: []\nbarking: false\n---\nBody ${title}\n`;

// One draft build of src/ (with the style guide) plus the plain pair, shared
// by every test.
let built;
function pages() {
  if (!built) {
    built = new Promise((resolve, reject) => {
      const files = { "en/blog/plain.md": plain("Plain"), "fr/blog/simple.md": plain("Simple") };
      withSite(
        files,
        async (out) => {
          const read = (p) => readFile(join(out, p), "utf8");
          resolve({
            en: await read("en/blog/style-guide/index.html"),
            fr: await read("fr/blog/guide-de-style/index.html"),
            plain: await read("en/blog/plain/index.html"),
            enIndex: await read("en/blog/index.html"),
            frIndex: await read("fr/blog/index.html"),
          });
        },
        { drafts: true },
      ).catch(reject);
    });
  }
  return built;
}

const head = (html) => html.slice(html.indexOf("<head>"), html.indexOf("</head>"));
// From the switch's opening tag to the end of its link.
const langSwitch = (html) => /class="lang-switch"[\s\S]*?<\/a>/.exec(html)?.[0] ?? "";

test("the EN article declares its language, canonical URL and hreflang alternates", async () => {
  const { en } = await pages();
  const h = head(en);
  assert.match(en, /<html lang="en"/);
  assert.match(h, new RegExp(`<link rel="canonical" href="${SITE}/en/blog/style-guide/">`));
  assert.match(h, new RegExp(`<link rel="alternate" hreflang="fr" href="${SITE}/fr/blog/guide-de-style/">`));
  assert.match(h, new RegExp(`<link rel="alternate" hreflang="en" href="${SITE}/en/blog/style-guide/">`));
  assert.match(h, new RegExp(`<link rel="alternate" hreflang="x-default" href="${SITE}/en/blog/style-guide/">`));
});

test("the FR article points x-default at the EN version", async () => {
  const { fr } = await pages();
  const h = head(fr);
  assert.match(fr, /<html lang="fr"/);
  assert.match(h, new RegExp(`<link rel="canonical" href="${SITE}/fr/blog/guide-de-style/">`));
  assert.match(h, new RegExp(`<link rel="alternate" hreflang="x-default" href="${SITE}/en/blog/style-guide/">`));
});

test("the head carries Open Graph, Twitter and the language's feed", async () => {
  const { en, fr } = await pages();
  const h = head(en);
  assert.match(h, /<meta property="og:locale" content="en_US">/);
  assert.match(h, new RegExp(`<meta property="og:url" content="${SITE}/en/blog/style-guide/">`));
  assert.match(h, new RegExp(`<meta property="og:image" content="${SITE}/assets/blog/og-en.png">`));
  assert.match(h, /<meta property="og:title" content="[^"]+">/);
  assert.match(h, /<meta name="description" content="[^"]+">/);
  assert.match(h, /<meta name="twitter:card" content="summary_large_image">/);
  assert.match(h, /<link rel="alternate" type="application\/atom\+xml"[^>]*href="\/en\/feed\.xml"/);
  assert.match(head(fr), /<meta property="og:locale" content="fr_FR">/);
  assert.match(head(fr), new RegExp(`og-fr\\.png`));
});

test("the share images keep their paths and are 1200 × 630", async () => {
  const { en, fr } = await pages();
  for (const [lang, html] of [["en", en], ["fr", fr]]) {
    const path = `/assets/blog/og-${lang}.png`;
    assert.match(head(html), new RegExp(`<meta property="og:image" content="${SITE}${path}">`));
    assert.match(head(html), new RegExp(`<meta name="twitter:image" content="${SITE}${path}">`));
    // A PNG opens with its 8-byte signature, then the IHDR chunk: length (4),
    // type (4), width (4, big-endian), height (4).
    const png = await readFile(join("src", path));
    assert.deepEqual([...png.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], `${path} is a PNG`);
    assert.equal(png.toString("latin1", 12, 16), "IHDR", `${path} starts with its header`);
    assert.equal(png.readUInt32BE(16), 1200, `${path} width`);
    assert.equal(png.readUInt32BE(20), 630, `${path} height`);
  }
});

test("<head> opens with charset, viewport and colour scheme, then the theme script, before the stylesheets", async () => {
  const h = head((await pages()).en);
  const first = h.replace(/^<head>\s*/, "");
  assert.ok(
    /^<meta charset="utf-8">\s*<meta name="viewport"[^>]*>\s*<meta name="color-scheme" content="light dark">\s*(<meta name="theme-color"[^>]*>\s*){2}<script>/.test(first),
    "charset, viewport, color-scheme and theme-color, then the theme script must open <head>",
  );
  assert.ok(h.indexOf("<script>") < h.indexOf('rel="stylesheet"'), "theme script before every stylesheet");
  assert.ok(h.indexOf("tokens.css") < h.indexOf("blog.css"), "tokens.css before blog.css");
});

test("a Barking article shows the prototype warning; another does not", async () => {
  const { en, fr, plain: other } = await pages();
  assert.ok(en.includes(labels.en.prototypeTitle));
  assert.ok(fr.includes(labels.fr.prototypeTitle));
  assert.ok(!other.includes(labels.en.prototypeTitle));
});

test("the style guide renders its diagram as an inline SVG with a title", async () => {
  const { en, fr } = await pages();
  assert.match(en, /<svg[^>]*>[\s\S]*?<title[^>]*>[^<]+<\/title>/);
  assert.match(fr, /<svg[^>]*>[\s\S]*?<title[^>]*>[^<]+<\/title>/);
});

test("article h2 and h3 carry ids to link a section", async () => {
  const { en, fr } = await pages();
  assert.match(en, /<h2 id="headings-and-paragraphs">Headings and paragraphs<\/h2>/);
  assert.match(en, /<h3 id="a-third-level-heading">/);
  assert.match(fr, /<h2 id="schema">Schéma<\/h2>/);
  // Under the sticky nav, a linked heading must not land hidden behind it.
  const css = await readFile("src/assets/blog/blog.css", "utf8");
  assert.match(css, /\.prose :is\(h2, h3\)\[id\] \{[^}]*scroll-margin-top:/);
});

test("code blocks are highlighted", async () => {
  const { en } = await pages();
  assert.match(en, /<pre class="language-rust"/);
  assert.match(en, /<span class="token keyword">/);
  assert.match(en, /<span class="token comment">/);
});

test("each list shows its own language only", async () => {
  const { enIndex, frIndex } = await pages();
  assert.match(frIndex, /<html lang="fr"/);
  assert.match(frIndex, /href="\/fr\/blog\/guide-de-style\/"/);
  assert.doesNotMatch(frIndex, /\/en\/blog\/style-guide\//);
  assert.match(enIndex, /href="\/en\/blog\/style-guide\/"/);
  assert.doesNotMatch(enIndex, /\/fr\/blog\/guide-de-style\//);
});

test("the language switch links to the translation, else to the other list", async () => {
  const { en, fr, enIndex } = await pages();
  const sw = langSwitch(en);
  assert.match(sw, /<a [^>]*href="\/fr\/blog\/guide-de-style\/"/);
  assert.match(sw, /hreflang="fr"/);
  assert.match(sw, /lang="fr"/);
  assert.match(langSwitch(fr), /href="\/en\/blog\/style-guide\/"/);
  assert.match(langSwitch(enIndex), /href="\/fr\/blog\/"/);
});

test("the language switch link is named in the page's language, its code in the other", async () => {
  const { en, fr } = await pages();
  const link = (html) => /<a [^>]*hreflang[^>]*>[\s\S]*?<\/a>/.exec(langSwitch(html))?.[0] ?? "";
  for (const [html, lang, other] of [[en, "en", "fr"], [fr, "fr", "en"]]) {
    const a = link(html);
    // The name starts with the visible code (WCAG 2.5.3, label in name), then
    // says where it goes in the page's language. The <a> carries no lang;
    // only the visible code is marked as the other language.
    assert.doesNotMatch(/<a [^>]*>/.exec(a)[0], /\s(lang|aria-label)=/);
    assert.ok(a.includes(`<span lang="${other}">${other.toUpperCase()}</span><span class="visually-hidden"> (${labels[lang].readIn})</span>`), a);
  }
});

test("article pages link previous and next within the same language", async () => {
  const { en } = await pages();
  // The style guide (2026-11-18) is newer than the plain article (2026-01-01).
  assert.match(en, /<nav class="post-nav"[\s\S]*href="\/en\/blog\/plain\/"[\s\S]*<\/nav>/);
  const postNav = /<nav class="post-nav"[\s\S]*?<\/nav>/.exec(en)[0];
  assert.doesNotMatch(postNav, /\/fr\//);
});

test("the footer carries the FrenchMark with both coqs, swapped by theme", async () => {
  const { en, fr } = await pages();
  const footer = (html) => /<footer[\s\S]*<\/footer>/.exec(html)[0];
  assert.ok(footer(en).includes(labels.en.frenchMark));
  assert.ok(footer(fr).includes(labels.fr.frenchMark));
  assert.match(footer(en), /coq-light\.svg/);
  assert.match(footer(en), /coq-dark\.svg/);
});

// With large text on a 280 or 300px screen the footer's row of links was as
// wide as its widest link, "github.com/nakocorp" (285px at 25px Fira Code),
// and pushed the page 21px sideways. That link may break after its slash,
// where an address breaks; every other link is one word, so the row wraps
// between links. Each link's target is at least 24px high (44px under a
// coarse pointer): a box laid over it that moves nothing.
test("the footer's links wrap between links on any screen, and each keeps its target", async () => {
  const { en, fr } = await pages();
  const footer = (html) => /<footer[\s\S]*<\/footer>/.exec(html)[0];
  for (const html of [en, fr]) {
    const links = [...footer(html).matchAll(/<a [^>]*>([\s\S]*?)<\/a>/g)].map((m) => m[1].trim());
    assert.ok(links.length > 8, "the footer lists its links");
    for (const text of links) {
      assert.doesNotMatch(text.replace(/<wbr>/g, ""), /\s/, `"${text}": a footer link of several words`);
      if (text.replace(/<wbr>/g, "").includes("/")) assert.match(text, /^[^/]*\/<wbr>[^/]*$/, `"${text}": an address that cannot break after its slash`);
    }
  }
  const css = (await readFile("src/assets/blog/chrome.css", "utf8")).replace(/\/\*[\s\S]*?\*\//g, "");
  assert.match(css, /\.site-footer a \{[^}]*position: relative;/);
  assert.match(css, /\.site-footer a::after \{[^}]*content: "";[^}]*position: absolute;[^}]*inset: min\(0px, \(100% - 24px\) \/ 2\);/);
  assert.match(css, /@media \(pointer: coarse\) \{\s*\.site-footer a::after \{ inset: min\(0px, \(100% - 44px\) \/ 2\); \}/);
});

test("blog header is the site header: lockup, sections, EN / FR, GitHub, in the page's language", async () => {
  const { en, fr, frIndex } = await pages();
  const nav = (html) => /<header class="site-nav">[\s\S]*?<\/header>/.exec(html)[0];
  for (const [html, lang] of [[en, "en"], [fr, "fr"]]) {
    const n = nav(html);
    const home = labels[lang].homeUrl;
    assert.match(n, new RegExp(`<a class="brand" href="${home}"`));
    assert.match(n, /<span class="brand-name">Barking<\/span>/);
    assert.match(n, /<span class="brand-by">by NakoCorp<\/span>/);
    // The homepage sections, in the homepage of the page's language.
    for (const id of ["how", "security"]) assert.match(n, new RegExp(`href="${home}#${id}"`), id);
    assert.match(n, /class="nav-gh" href="https:\/\/github.com\/nakocorp\/barking"/);
    // One list of links: a native popover under the Menu button (inline from
    // 67.5625em in chrome.css), which needs no script.
    assert.match(n, new RegExp(`<button type="button" class="menu-button" popovertarget="site-menu" aria-controls="site-menu">[\\s\\S]*?<span>${labels[lang].navMenu}</span></button>`));
    assert.match(n, /<ul id="site-menu" class="nav-list" popover(="")?>/);
    // Two groups (Barking, Sponsor), each a popover list under its button,
    // nested in the one list; the sponsor group links the transparency page.
    assert.equal((n.match(/<ul /g) || []).length, 3);
    for (const id of ["nav-product", "nav-funding"])
      assert.match(n, new RegExp(`<button type="button" class="nav-group-trigger[^"]*" popovertarget="${id}" aria-controls="${id}">[\\s\\S]*?<ul id="${id}" class="nav-sub" popover`));
    assert.ok(/<ul id="nav-funding"[\s\S]*?<\/ul>/.exec(n)[0].includes(`href="${labels[lang].transparencyUrl}"`));
  }
  assert.match(nav(fr), new RegExp(labels.fr.navSecurity));
  // EN always comes first, as on the homepage; the current language is not a link.
  assert.match(nav(frIndex), /<a href="\/en\/blog\/"[^>]*><span lang="en">EN<\/span><span class="visually-hidden">[^<]*<\/span><\/a><span aria-hidden="true">\/<\/span><span aria-current="true" lang="fr">FR<\/span>/);
  assert.match(nav(frIndex), /href="\/fr\/blog\/" aria-current="page"/);
});

test("articles carry the reading aids and a cover; the list features the latest article", async () => {
  const { en, enIndex } = await pages();
  assert.match(en, /<div class="reading-progress" aria-hidden="true"><span data-progress[^>]*><\/span><\/div>/);
  assert.match(en, /<nav class="toc" aria-label="On this page" data-toc[^>]* hidden/);
  assert.match(en, /<script src="\/assets\/blog\/blog.js" defer[^>]*><\/script>/);
  assert.match(en, /<div class="article-cover">\s*<figure class="sky-figure"/);
  // blog.js puts the copy button's icons beside its word, from the layout.
  for (const name of ["copy", "done"])
    assert.match(en, new RegExp(`<template data-copy-icon="${name}"><svg class="icon"[^>]* width="12" height="12"[^>]*>[\\s\\S]*?</svg></template>`), name);
  // The feature card's one link is its title's (stretched over its text).
  assert.match(enIndex, /<div class="feature-card"[^>]*>[\s\S]*?<h2[^>]*><a class="feature-link" href="\/en\/blog\/[^"]+\/">/);
});

test("the list carries its tools hidden until index.js shows them, and every article once in the list", async () => {
  const { enIndex, frIndex } = await pages();
  assert.match(enIndex, /<div class="index-tools" role="search" aria-label="Filter articles" data-index-tools[^>]* hidden/);
  assert.match(enIndex, /<script src="\/assets\/blog\/index.js" defer[^>]*><\/script>/);
  // The search field shows the search pixel icon, 24px, beside its label.
  assert.match(enIndex, /<div class="index-search">\s*<label[^>]*>[^<]+<\/label>\s*<svg class="icon"[^>]* width="24" height="24"/);
  assert.match(frIndex, /placeholder="Rechercher"/);
  // Topics: shared tags only, never the tag every article carries.
  assert.match(enIndex, /data-topic="security"/);
  assert.doesNotMatch(enIndex, /data-topic="barking"/);
  // The latest article is the feature card and the first, hidden, row.
  const feature = enIndex.match(/<a class="feature-link" href="([^"]+)"/)[1];
  const rows = [...enIndex.matchAll(/<li class="post-item"( data-lead)?[^>]*>\s*<a class="post-thumb" href="([^"]+)"/g)];
  assert.equal(rows[0][1], " data-lead");
  assert.equal(rows[0][2], feature);
  assert.equal(new Set(rows.map((r) => r[2])).size, rows.length);
  assert.equal(rows.filter((r) => r[1]).length, 1);
});

test("every page announces both feeds of its language", async () => {
  const { fr } = await pages();
  assert.match(fr, /<link rel="alternate" type="application\/atom\+xml"[^>]*href="\/fr\/feed\.xml">/);
  assert.match(fr, /<link rel="alternate" type="application\/rss\+xml"[^>]*href="\/fr\/rss\.xml">/);
});

test("blog pages record their language under the homepage's key", async () => {
  const { en, frIndex } = await pages();
  assert.match(en, /localStorage\.setItem\("nakocorp-lang", "en"\)/);
  assert.match(frIndex, /localStorage\.setItem\("nakocorp-lang", "fr"\)/);
});

test("blocks that scroll sideways take the keyboard focus, named", async () => {
  const { en } = await pages();
  assert.match(en, /<pre class="language-rust" tabindex="0" role="region" aria-label="Code">/);
  const out = scrollRegions(
    '<table><caption>Who <em>sees</em> it</caption></table><table></table><figure>\n<svg class="diagram x"></svg></figure><figure><img></figure><pre tabindex="-1">',
    labels.fr,
  );
  assert.match(out, /<div class="table-scroll" tabindex="0" role="region" aria-label="Who sees it"><table>/);
  assert.match(out, /<div class="table-scroll" tabindex="0" role="region" aria-label="Tableau"><table><\/table><\/div>/);
  assert.match(out, /<figure tabindex="0">\n<svg class="diagram x">/);
  assert.match(out, /<figure><img>/);
  assert.match(out, /<pre tabindex="-1">/);
});

test("an article describes itself as a BlogPosting and links its tags to the list", async () => {
  const { en } = await pages();
  const ld = JSON.parse(head(en).match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1]);
  assert.equal(ld["@type"], "BlogPosting");
  assert.equal(ld.inLanguage, "en");
  assert.equal(ld.url, `${SITE}/en/blog/style-guide/`);
  assert.equal(ld.image, `${SITE}/assets/blog/og-en.png`);
  assert.equal(ld.publisher.name, "NakoCorp");
  assert.ok(ld.datePublished && ld.dateModified);
  assert.match(head(en), /<meta property="article:tag" content="[^"]+">/);
  assert.match(en, /<a class="tag" href="\/en\/blog\/\?topic=[^"]+">#/);
});

// A stylesheet with its no-preference blocks taken out (comments first).
function outsideNoPreference(css) {
  let outside = css;
  for (let at; (at = outside.indexOf("@media (prefers-reduced-motion: no-preference)")) >= 0; ) {
    let depth = 0;
    let end = at;
    for (let i = outside.indexOf("{", at); i < outside.length; i++) {
      if (outside[i] === "{") depth++;
      else if (outside[i] === "}" && --depth === 0) {
        end = i + 1;
        break;
      }
    }
    outside = outside.slice(0, at) + outside.slice(end);
  }
  return outside;
}

test("motion is opt-in and never loops forever, in every stylesheet of the blog, the docs, the chrome, the funding pages and the scenes", async () => {
  // The blog's diagrams (blog.css), the covers' scenes (sky.css), the docs'
  // figures (docs.css), the header and footer (chrome.css), the sponsor and
  // transparency pages (funding.css) and the network map (network.css).
  for (const file of [
    "src/assets/blog/blog.css",
    "design/web/sky.css",
    "src/assets/docs/docs.css",
    "src/assets/blog/chrome.css",
    "src/assets/blog/funding.css",
    "src/assets/blog/network.css",
  ]) {
    const css = (await readFile(file, "utf8")).replace(/\/\*[\s\S]*?\*\//g, "");
    assert.doesNotMatch(css, /\binfinite\b/, file);
    // Every animation sits in a no-preference block; outside them, only the
    // rules that switch it off (print).
    let outside = outsideNoPreference(css);
    assert.ok(outside.length < css.length, `${file}: no no-preference block`);
    outside = outside.replace(/@keyframes[^{]+\{(?:[^{}]*\{[^}]*\})*[^}]*\}/g, "");
    for (const [decl] of outside.matchAll(/animation(-name)?:[^;}]*/g))
      assert.match(decl, /^animation(-name)?:\s*none\b/, `${file}: ${decl}`);
  }
});

test("the header's transitions run only where motion is welcome: each one outside the no-preference query is undone under reduce", async () => {
  const css = (await readFile("src/assets/blog/chrome.css", "utf8")).replace(/\/\*[\s\S]*?\*\//g, "");
  const reduce = [...css.matchAll(/@media \(prefers-reduced-motion: reduce\) \{([\s\S]*?)\n\}/g)].map((m) => m[1]).join("\n");
  for (const [, selector] of outsideNoPreference(css).matchAll(/([^{};]+)\{[^{}]*\btransition:\s*(?!none)[^;}]+/g)) {
    const sel = selector.trim();
    assert.ok(reduce.includes(`${sel} { transition: none; }`), `${sel}: a transition with no counterpart under reduced motion`);
  }
});

// Every rule of a stylesheet, with the at-rules that hold it (comments out).
function rulesOf(css) {
  const found = [];
  const walk = (text, within) => {
    let i = 0;
    while (i < text.length) {
      const open = text.indexOf("{", i);
      if (open < 0) break;
      const prelude = text.slice(i, open).trim().split(";").pop().trim();
      let depth = 1, j = open + 1;
      for (; j < text.length && depth; j++) depth += text[j] === "{" ? 1 : text[j] === "}" ? -1 : 0;
      const body = text.slice(open + 1, j - 1);
      if (prelude.startsWith("@")) walk(body, [...within, prelude]);
      else found.push({ selector: prelude, body, within });
      i = j;
    }
  };
  walk(css.replace(/\/\*[\s\S]*?\*\//g, ""), []);
  return found;
}

test("the index's lead heading is held to its column, so a long word breaks instead of widening the page", async () => {
  // .feature-body is a column flex container aligned to the start: without
  // a cap its heading is as wide as its widest word, whatever overflow-wrap says.
  const rules = rulesOf(await readFile("src/assets/blog/blog.css", "utf8"));
  const body = rules.find((r) => r.selector === ".feature-body" && r.within.length === 0)?.body ?? "";
  assert.match(body, /display:\s*flex/, "the card's text column is no longer a flex container: check this test still means something");
  const heading = rules.filter((r) => r.selector === ".feature-body h2" && r.within.length === 0).map((r) => r.body).join(";");
  assert.match(heading, /max-inline-size:\s*100%/, ".feature-body h2 is not held to its column");
});

// With large text on a 280px screen two parts of the blog were wider than
// their column and pushed the page sideways: the prototype warning's text,
// a flex item beside its icon, held its longest word ("communications.",
// 213px in a 187px column), and the index's two order buttons ("Plus
// récents", "Plus anciens", 127px each) stayed on one line. The warning's
// text may now shrink and break a word too long for it, and the buttons wrap.
test("the prototype warning's text and the index's order buttons stay inside a narrow column", async () => {
  const rules = rulesOf(await readFile("src/assets/blog/blog.css", "utf8"));
  const top = (selector) => rules.filter((r) => r.selector === selector && r.within.length === 0).map((r) => r.body).join(";");
  assert.match(top(".warning"), /display:\s*flex/, "the warning is no longer a flex row: check this test still means something");
  assert.match(top(".warning > p"), /min-width:\s*0/, "the warning's text cannot shrink under its longest word");
  assert.match(top(".warning > p"), /overflow-wrap:\s*break-word/, "the warning's text cannot break a word too long for it");
  assert.match(top(".index-order"), /display:\s*inline-flex/, "the order group is no longer a flex row: check this test still means something");
  assert.match(top(".index-order"), /flex-wrap:\s*wrap/, "the order buttons cannot wrap");
});

test("a heading's word is hyphenated only on a screen under 18em, in every stylesheet of the site and the blog", async () => {
  for (const file of ["src/assets/css/site.css", "src/assets/blog/blog.css"]) {
    const rules = rulesOf(await readFile(file, "utf8"));
    const headings = rules.filter((r) => /\bh[1-3]\b/.test(r.selector) && /hyphens:\s*auto/.test(r.body));
    assert.ok(headings.length > 0, `${file}: no heading is ever hyphenated`);
    for (const rule of headings) {
      assert.deepEqual(rule.within, ["@media (width < 18em)"], `${file}: "${rule.selector}" hyphenates outside the narrow-screen query`);
    }
  }
});

// A selector list, split at its top-level commas (not inside :has() or :is()).
const selectorsOf = (selector) => {
  const out = [];
  let depth = 0, from = 0;
  for (let i = 0; i < selector.length; i++) {
    if (selector[i] === "(") depth++;
    else if (selector[i] === ")") depth--;
    else if (selector[i] === "," && depth === 0) out.push(selector.slice(from, i).trim()), (from = i + 1);
  }
  return [...out, selector.slice(from).trim()];
};
const STYLESHEETS = ["src/assets/blog/chrome.css", "src/assets/blog/blog.css", "src/assets/docs/docs.css"];

test("an app screenshot is a picture inside figure.shot, in an article (as written today) and in the docs (as docs-render now builds it); one rule gives .device-frame and figure.shot > picture the same frame; no article file changes", async () => {
  // Articles: each <picture> is the only child of a <figure class="shot">,
  // written by hand, with no frame class of its own: the frame is CSS's.
  for (const file of ["src/en/blog/see-where-it-went.md", "src/fr/blog/voir-ou-est-passe-votre-message.md"]) {
    const md = await readFile(file, "utf8");
    const pictures = md.match(/<picture>/g) ?? [];
    assert.ok(pictures.length >= 3, `${file}: its screenshots are gone`);
    assert.equal((md.match(/<figure class="shot">\n<picture>/g) ?? []).length, pictures.length, `${file}: a picture outside figure.shot`);
    assert.doesNotMatch(md, /device-frame|<figure class="shot [^"]*"/, `${file}: the frame belongs to the stylesheet`);
  }
  // The docs: a screenshot with a dark twin becomes the same figure, on its
  // own (not inside a paragraph).
  const page = { version: "0.11", release: "0.11.2", latest: true, lang: "en", path: "app", section: "app", title: "App", description: "d", sourcePath: "docs/en/app/index.md" };
  const ctx = { md: createDocsMarkdown(), figure: () => null, pageExists: () => true, fileExists: (v, p) => p.endsWith("-dark.png"), repo: "NaKoCorp/Barking", assetBase: "/docs-assets/0.11", urlFor };
  const html = renderDocBody({ ...page, body: "Before.\n\n![Contacts](../../assets/screens/contacts-light.png)\n\nAfter." }, ctx);
  assert.match(html, /<p>Before\.<\/p>\n<figure class="shot"><picture><source data-theme-dark [^>]*><img [^>]*><\/picture><\/figure>\n<p>After\.<\/p>/);
  // One rule frames both, top level, as DESIGN.md's device frame says.
  const rules = rulesOf(await readFile("src/assets/blog/chrome.css", "utf8"));
  const frame = rules.filter((r) => r.within.length === 0 && selectorsOf(r.selector).includes(".device-frame") && selectorsOf(r.selector).includes("figure.shot > picture"));
  assert.equal(frame.length, 1, "no single rule frames .device-frame and figure.shot > picture");
  assert.match(frame[0].body, /border:\s*1px solid var\(--border-strong\)/);
  assert.match(frame[0].body, /border-radius:\s*var\(--radius-panel\)/);
  assert.match(frame[0].body, /max-inline-size:\s*min\(100%, 390px\)/);
  assert.doesNotMatch(frame[0].body, /shadow/);
  // No other rule draws a second outline or corner on a screenshot.
  for (const file of STYLESHEETS) {
    for (const r of rulesOf(await readFile(file, "utf8"))) {
      if ((r.selector === frame[0].selector && r.body === frame[0].body) || !/\bshot\b|picture/.test(r.selector)) continue;
      assert.doesNotMatch(r.body, /(^|;)\s*border(-radius)?\s*:/, `${file}: "${r.selector}" frames a screenshot a second time`);
    }
  }
});

test("a figure's frame is the hairline and its caption the meta role", async () => {
  const rules = rulesOf(await readFile("src/assets/blog/blog.css", "utf8"));
  // One rule frames an article's diagram and a docs figure alike.
  const frame = rules.filter((r) => r.within.length === 0 && selectorsOf(r.selector).includes(".prose figure:has(> .diagram)") && selectorsOf(r.selector).includes(".docs-figure"));
  assert.equal(frame.length, 1, "no single rule frames the article's diagrams and the docs figures");
  // A solid hairline, the identity's settled frame: a dotted or dashed one
  // means "not settled yet", and a drawing uses that inside the frame.
  assert.match(frame[0].body, /border:\s*1px solid var\(--border-strong\)/);
  assert.doesNotMatch(frame[0].body, /dotted|dashed/);
  assert.match(frame[0].body, /border-radius:\s*var\(--radius-card\)/);
  // The caption: the meta role (Fira Code 400 at the caption size, 1.5), in
  // the muted text colour, as a sky's key is.
  const caption = rules.filter((r) => r.within.length === 0 && selectorsOf(r.selector).includes(".prose figcaption"));
  assert.equal(caption.length, 1);
  assert.match(caption[0].body, /font:\s*400 var\(--size-caption\) \/ 1\.5 var\(--font-mono\)/);
  assert.match(caption[0].body, /color:\s*var\(--fg-muted\)/);
  // No other rule gives a docs figure another border.
  for (const file of STYLESHEETS) {
    for (const r of rulesOf(await readFile(file, "utf8"))) {
      if ((r.selector === frame[0].selector && r.body === frame[0].body) || !/docs-figure/.test(r.selector)) continue;
      assert.doesNotMatch(r.body, /(^|;)\s*border\s*:/, `${file}: "${r.selector}"`);
    }
  }
});

// The tests build from temporary copies of src/ at the repository root
// (helpers/site.js); a crashed run leaves them where `git add -A` would see
// them, so each copy ignores itself. The repository's .gitignore cannot list
// them: Eleventy reads it too, and would ignore the whole input.
test("the temporary copies of src/ the tests make are ignored by git", async () => {
  const helper = await readFile("tests/helpers/site.js", "utf8");
  assert.match(helper, /const input = await mkdtemp\(join\(process\.cwd\(\), "\.tmp-src-"\)\);\s*let out;\s*try \{\s*await writeFile\(join\(input, "\.gitignore"\), "\*\\n"\);/);
  assert.doesNotMatch(await readFile(".gitignore", "utf8"), /tmp-src/, "Eleventy would ignore the tests' input");
});
