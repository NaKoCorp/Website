import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { withSite } from "./helpers/site.js";
import { labels } from "../lib/i18n.js";
import { scrollRegions } from "../lib/blog-data.js";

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

test("cover and diagram motion is opt-in and never loops forever", async () => {
  // The blog's diagrams (blog.css) and the covers' scenes (sky.css).
  for (const file of ["src/assets/blog/blog.css", "design/web/sky.css"]) {
    const css = (await readFile(file, "utf8")).replace(/\/\*[\s\S]*?\*\//g, "");
    assert.doesNotMatch(css, /\binfinite\b/, file);
    // Every animation sits in a no-preference block; outside them, only the
    // rules that switch it off (print).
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
    assert.ok(outside.length < css.length, `${file}: no no-preference block`);
    outside = outside.replace(/@keyframes[^{]+\{(?:[^{}]*\{[^}]*\})*[^}]*\}/g, "");
    for (const [decl] of outside.matchAll(/animation(-name)?:[^;}]*/g))
      assert.match(decl, /^animation(-name)?:\s*none\b/, `${file}: ${decl}`);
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
