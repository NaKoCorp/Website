import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { buildSite } from "./helpers/build.js";
import { labels } from "../lib/i18n.js";

const SITE = "https://www.nakocorp.com";
// The privacy policy, the terms of use, the support page and the moderation
// page, each with its translation.
const PAGES = [
  { lang: "en", url: "/en/privacy/", alt: "/fr/confidentialite/" },
  { lang: "fr", url: "/fr/confidentialite/", alt: "/en/privacy/" },
  { lang: "en", url: "/en/terms/", alt: "/fr/conditions/" },
  { lang: "fr", url: "/fr/conditions/", alt: "/en/terms/" },
  { lang: "en", url: "/en/support/", alt: "/fr/support/" },
  { lang: "fr", url: "/fr/support/", alt: "/en/support/" },
  { lang: "en", url: "/en/moderation/", alt: "/fr/moderation/" },
  { lang: "fr", url: "/fr/moderation/", alt: "/en/moderation/" },
];

let out;
const site = async () => (out ??= await buildSite());
const page = async (url) => readFile(join(await site(), url, "index.html"), "utf8");

for (const p of PAGES) {
  test(`${p.url} declares its language and links its translation`, async () => {
    const html = await page(p.url);
    const head = html.slice(html.indexOf("<head>"), html.indexOf("</head>"));
    assert.match(html, new RegExp(`<html lang="${p.lang}"`));
    assert.match(head, new RegExp(`<link rel="canonical" href="${SITE}${p.url}">`));
    assert.match(head, new RegExp(`hreflang="${p.lang === "en" ? "fr" : "en"}" href="${SITE}${p.alt}"`));
    const en = p.lang === "en" ? p.url : p.alt;
    assert.match(head, new RegExp(`hreflang="x-default" href="${SITE}${en}"`));
    // The language switch goes to the translation, not to the blog.
    const sw = /class="lang-switch"[\s\S]*?<\/a>/.exec(html)[0];
    assert.ok(sw.includes(`href="${p.alt}"`), sw);
    assert.ok(html.includes("mailto:support@nakocorp.com"));
    assert.match(head, /<title>[^<]* · NakoCorp<\/title>/);
  });
}

test("the blog footer links the pages in its language", async () => {
  const en = await readFile(join(await site(), "en/blog/index.html"), "utf8");
  const fr = await readFile(join(await site(), "fr/blog/index.html"), "utf8");
  for (const url of ["/en/privacy/", "/en/terms/", "/en/support/"]) assert.ok(en.includes(`href="${url}"`), url);
  for (const url of ["/fr/confidentialite/", "/fr/conditions/", "/fr/support/"]) assert.ok(fr.includes(`href="${url}"`), url);
});

test("the homepage footer links privacy and the terms in its language", async () => {
  const en = await readFile(join(await site(), "index.html"), "utf8");
  const fr = await readFile(join(await site(), "fr/index.html"), "utf8");
  const footer = (html) => /<footer[\s\S]*<\/footer>/.exec(html)[0];
  assert.ok(footer(en).includes('href="/en/privacy/"'));
  assert.ok(footer(fr).includes('href="/fr/confidentialite/"'));
  assert.ok(footer(en).includes('href="/en/terms/"'));
  assert.ok(footer(fr).includes('href="/fr/conditions/"'));
});

test("the sitemap lists the pages with their alternates", async () => {
  const xml = await readFile(join(await site(), "sitemap.xml"), "utf8");
  for (const p of PAGES) assert.ok(xml.includes(`<loc>${SITE}${p.url}</loc>`), p.url);
  assert.ok(xml.includes(`hreflang="fr" href="${SITE}/fr/confidentialite/"`));
});

// Support: a redirect to the docs help page when docs exist, else its content.
async function buildDocs(dir, fn) {
  const { withSite } = await import("./helpers/site.js");
  const previous = process.env.BARKING_DOCS_DIR;
  process.env.BARKING_DOCS_DIR = dir;
  try {
    await withSite({}, async (o) => {
      await fn((p) => readFile(join(o, p), "utf8"));
    });
  } finally {
    if (previous === undefined) delete process.env.BARKING_DOCS_DIR;
    else process.env.BARKING_DOCS_DIR = previous;
  }
}

test("with docs, the support pages redirect to the help page and leave the sitemap", async () => {
  await buildDocs("tests/fixtures/docs", async (read) => {
    const sitemap = await read("sitemap.xml");
    for (const lang of ["en", "fr"]) {
      const html = await read(`${lang}/support/index.html`);
      const help = `/${lang}/docs/app/help/`;
      assert.ok(html.includes(`<meta http-equiv="refresh" content="0; url=${help}">`));
      assert.ok(html.includes(`<link rel="canonical" href="${SITE}${help}">`));
      assert.ok(html.includes(`<a href="${help}"`));
      assert.ok(html.includes('<meta name="robots" content="noindex">'));
      assert.match(html, new RegExp(`<html lang="${lang}">`));
      assert.ok(html.includes('<link rel="icon" href="/assets/nakocorp-logo.svg" type="image/svg+xml">'));
      // Dark visitors: the theme script, then the inline palette (its values
      // are checked below), and no stylesheet file to wait for.
      const head = html.slice(0, html.indexOf("</head>"));
      assert.ok(head.indexOf("root.dataset.theme = stored() || system();") < head.indexOf("<style>"));
      assert.doesNotMatch(head, /rel="stylesheet"/);
      assert.ok(!sitemap.includes(`/${lang}/support/`));
      assert.ok(sitemap.includes(`/${lang}/privacy/`) || sitemap.includes(`/${lang}/confidentialite/`));
      assert.ok((await read(`${lang}/docs/app/help/index.html`)).length > 0);
      const blog = await read(`${lang}/blog/index.html`);
      const footer = /<footer[\s\S]*<\/footer>/.exec(blog)[0];
      assert.ok(footer.includes(`href="/${lang}/docs/"`));
      assert.ok(!footer.includes("/support/") && !footer.includes(">Support<") && !footer.includes(">Assistance<"));
      assert.ok(!blog.includes(`href="/${lang}/support/"`));
    }
  });
});

test("without docs, the support pages keep their content", async () => {
  await buildDocs(join(process.cwd(), "tests/fixtures/none"), async (read) => {
    const sitemap = await read("sitemap.xml");
    for (const lang of ["en", "fr"]) {
      const html = await read(`${lang}/support/index.html`);
      assert.ok(!html.includes('http-equiv="refresh"'));
      assert.ok(html.includes("mailto:support@nakocorp.com"));
      assert.ok(sitemap.includes(`${SITE}/${lang}/support/`));
    }
  });
});

test("with docs, the homepage links them in its language from the nav and the footer, and not support", async () => {
  await buildDocs(join(process.cwd(), "tests/fixtures/docs"), async (read) => {
    for (const [file, lang] of [["index.html", "en"], ["fr/index.html", "fr"]]) {
      const html = await read(file);
      const nav = /<nav[\s\S]*?<\/nav>/.exec(html)[0];
      const footer = /<footer[\s\S]*<\/footer>/.exec(html)[0];
      for (const part of [nav, footer]) assert.ok(part.includes(`href="/${lang}/docs/"`), lang);
      assert.ok(nav.indexOf(`/${lang}/docs/`) < nav.indexOf(`/${lang}/blog/`));
      assert.ok(!html.includes("/support/"));
    }
  });
});

// The sponsor page, in both languages, linked from the nav, the footer and the
// homepage's call to action.
const SPONSOR = [
  { lang: "en", url: "/en/sponsor/", alt: "/fr/soutenir/", home: "index.html" },
  { lang: "fr", url: "/fr/soutenir/", alt: "/en/sponsor/", home: "fr/index.html" },
];

for (const p of SPONSOR) {
  test(`${p.url} links its translation and GitHub Sponsors`, async () => {
    const html = await page(p.url);
    const head = html.slice(html.indexOf("<head>"), html.indexOf("</head>"));
    assert.match(html, new RegExp(`<html lang="${p.lang}"`));
    assert.match(head, new RegExp(`hreflang="${p.lang === "en" ? "fr" : "en"}" href="${SITE}${p.alt}"`));
    assert.ok(html.includes('class="sponsor-button" href="https://github.com/sponsors/NaKoCorp"'));
    // The cost table is wrapped in a scroll region like every prose table.
    assert.ok(html.includes('class="table-scroll"'));
  });

  test(`the ${p.lang} homepage links the sponsor page from the nav, the call to action and the footer`, async () => {
    const html = await readFile(join(await site(), p.home), "utf8");
    const nav = /<header class="site-nav">[\s\S]*?<\/header>/.exec(html)[0];
    const footer = /<footer[\s\S]*<\/footer>/.exec(html)[0];
    const cta = /<section[^>]*id="contribute"[\s\S]*?<\/section>/.exec(html)[0];
    for (const part of [nav, footer, cta]) assert.ok(part.includes(`href="${p.url}"`));
  });
}

test("the sitemap lists the sponsor pages", async () => {
  const xml = await readFile(join(await site(), "sitemap.xml"), "utf8");
  for (const p of SPONSOR) assert.ok(xml.includes(`<loc>${SITE}${p.url}</loc>`), p.url);
});

// Every live scene of a page: its whole <figure class="sky-figure">.
function scenes(html) {
  const found = [];
  const open = /<figure class="sky-figure"/g;
  for (let m; (m = open.exec(html)); ) {
    let depth = 0;
    const tag = /<(\/?)figure\b/g;
    tag.lastIndex = m.index;
    for (let t; (t = tag.exec(html)); ) {
      depth += t[1] ? -1 : 1;
      if (depth === 0) {
        found.push({ start: m.index, end: t.index + "</figure>".length, html: html.slice(m.index, t.index + "</figure>".length) });
        break;
      }
    }
  }
  return found;
}
// The element that opens at `at`, to its matching close tag.
function element(html, at) {
  const name = /^<([a-z0-9]+)/.exec(html.slice(at))[1];
  const tag = new RegExp(`<(/?)${name}\\b`, "g");
  tag.lastIndex = at;
  let depth = 0;
  for (let t; (t = tag.exec(html)); ) {
    depth += t[1] ? -1 : 1;
    if (depth === 0) return html.slice(at, html.indexOf(">", t.index) + 1);
  }
  throw new Error(`unclosed <${name}>`);
}
// Blanche drawn in a scene (her group), placed as a file, or named. A
// fragment's own stylesheet names .sky-mascot to hide her when room is
// short: that rule is not her.
const MASCOT = /<[^>]*class="[^"]*\b(sky-)?mascot\b|\/mascot\/|Blanche/;
const TRANSPARENCY = { en: "/en/transparency/", fr: "/fr/transparence/" };

for (const p of SPONSOR) {
  test(`sponsor (${p.lang}): one live scene at the head (no-centre), outside every link; no mascot anywhere on the page or on the transparency page`, async () => {
    const html = await page(p.url);
    const all = scenes(html);
    assert.equal(all.length, 1, "one live scene");
    const [scene] = all;
    assert.match(scene.html, new RegExp(`^<figure class="sky-figure" data-sky="no-centre-${p.lang}"`));
    // At the head: inside the page's header, after the title block.
    const hero = html.indexOf('<header class="article-hero has-scene">');
    assert.ok(hero >= 0 && scene.start > html.indexOf("<h1>", hero), "after the title");
    assert.ok(scene.end < html.indexOf("</header>", hero), "inside the head");
    const before = html.slice(0, scene.start);
    assert.equal((before.match(/<a\b/g) ?? []).length, (before.match(/<\/a>/g) ?? []).length, "not inside a link");
    assert.doesNotMatch(scene.html, /<(a|button)\b|\shref=|\stabindex=/);
    // The layout loads the sky because the page holds one.
    assert.match(html, /<link rel="stylesheet" href="\/assets\/design\/sky\.css">/);
    assert.doesNotMatch(html, MASCOT, "no mascot on the sponsor page");
    const ledger = await page(TRANSPARENCY[p.lang]);
    assert.equal(scenes(ledger).length, 0, "the transparency page is grade 1: no scene");
    assert.doesNotMatch(ledger, MASCOT, "no mascot on the transparency page");
  });

  test(`sponsor (${p.lang}): tiers, amounts and the comparison table hold no sky`, async () => {
    const html = await page(p.url);
    const body = html.slice(html.indexOf('<div class="prose">'));
    const parts = [
      ...[...body.matchAll(/<ol class="tiers /g)].map((m) => element(body, m.index)),
      ...[...body.matchAll(/<table\b/g)].map((m) => element(body, m.index)),
      element(body, body.indexOf('<div class="buys">')),
      element(body, body.indexOf('<a class="ledger-link"')),
      element(body, body.search(/<figure[^>]*class="[^"]*goal/)),
    ];
    assert.equal(parts.length, 6, "two tier lists, the cost table, the comparison, the ledger link, the goal");
    for (const part of parts) {
      const name = /^<[^>]*>/.exec(part)[0];
      assert.doesNotMatch(part, /sky-|class="picto|data-sky/, `${name}: no sky, no dot pictogram`);
    }
    // Grade 1 carries pixel icons: the tiers and the comparison have theirs.
    assert.match(parts[0], /class="icon/);
    assert.match(parts[3], /class="icon/);
    assert.equal(scenes(body).length, 0, "no scene in the body");
  });
}

// Not found: GitHub Pages serves 404.html for a missing URL at any depth, so
// the page is read from wherever the visitor stands. It carries English and
// French side by side, and says all it has to say with scripts off.
const NOT_FOUND_STILL = /<picture class="still"><source srcset="\/assets\/design\/stills\/quiet\.still-ink\.svg" media="\(prefers-color-scheme: dark\)" data-theme-dark(="")?><img src="\/assets\/design\/stills\/quiet\.still-paper\.svg" alt="" width="288" height="164"><\/picture>/;

test("404.html: the quiet picture in Paper and in Ink, then an English section (its message, a link to /) and a French one (its message, a link to /fr/), each with its lang; all readable with scripts off", async () => {
  const html = await readFile(join(await site(), "404.html"), "utf8");
  assert.match(html, NOT_FOUND_STILL);
  assert.equal((html.match(/<img\b/g) ?? []).length, 1, "one picture");
  // Scripts off: what is left still says it, in both languages.
  const read = html.replace(/<script[\s\S]*?<\/script>/g, "");
  for (const lang of ["en", "fr"]) {
    const section = new RegExp(`<section lang="${lang}">([\\s\\S]*?)</section>`).exec(read);
    assert.ok(section, `no ${lang} section`);
    assert.ok(section[1].includes(labels[lang].notFound), `${lang}: its message`);
    assert.ok(new RegExp(`<a [^>]*href="${labels[lang].homeUrl}">${labels[lang].notFoundHome}<svg [^>]*>[\\s\\S]*?</svg></a>`).test(section[1]), `${lang}: its link home`);
  }
  assert.equal(labels.en.homeUrl, "/");
  assert.equal(labels.fr.homeUrl, "/fr/");
  assert.doesNotMatch(html, /<script[^>]+src=/, "no script file");
  assert.doesNotMatch(html, /<link[^>]+rel="stylesheet"/, "no stylesheet file");
  assert.match(html, /<meta name="robots" content="noindex">/);
  // Every URL is absolute from the root: the page is served at any depth.
  const urls = [...html.matchAll(/\s(?:href|src|srcset)="([^"]*)"/g), ...html.matchAll(/url\(["']?([^"')]+)/g)].map((m) => m[1]);
  assert.ok(urls.length >= 5);
  for (const url of urls) assert.match(url, /^\/(?!\/)/, `not absolute from the root: ${url}`);
});

test("404.html is not in the sitemap, the feeds or a collection", async () => {
  const out = await site();
  for (const file of ["sitemap.xml", "en/feed.xml", "fr/feed.xml", "en/rss.xml", "fr/rss.xml"])
    assert.ok(!(await readFile(join(out, file), "utf8")).includes("404.html"), file);
  const source = await readFile("src/404.njk", "utf8");
  const front = /^---\n([\s\S]*?)\n---/.exec(source)[1];
  assert.match(front, /^permalink: \/?404\.html$/m);
  assert.match(front, /^eleventyExcludeFromCollections: true$/m);
});

// The pages that stand alone (no stylesheet of the site, painted before
// anything loads) carry their own copy of the palette. Each value is the
// token file's, theme for theme: a raw token (--purple) its one value, a
// semantic one (--surface) its Paper value under the light rule and its Ink
// value under the dark rule and the system's dark rule.
function tokenValues(css) {
  const block = (selector) => {
    const at = css.indexOf(`${selector} {`);
    assert.ok(at >= 0, `tokens.css: no ${selector} block`);
    return Object.fromEntries(
      [...css.slice(at, css.indexOf("}", at)).matchAll(/(--[a-z0-9-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]),
    );
  };
  const raw = block(":root");
  const resolve = (value) => {
    const ref = /^var\((--[a-z0-9-]+)\)$/.exec(value);
    return (ref ? raw[ref[1]] : value).toLowerCase();
  };
  const theme = (values) => Object.fromEntries(Object.entries(values).map(([k, v]) => [k, resolve(v)]));
  return {
    raw: theme(raw),
    light: theme(block(':root,\n[data-theme="light"]')),
    dark: theme(block('[data-theme="dark"]')),
  };
}

// The palette rules of a page's inline styles, by theme: { raw, light, dark,
// system }, each { "--name": "#value" }.
function inlinePalette(html) {
  const css = [...html.matchAll(/<style>([\s\S]*?)<\/style>/g)].map((m) => m[1]).join("\n");
  const rules = { raw: {}, light: {}, dark: {}, system: {} };
  const SELECTORS = [
    [/^:root$/, "raw"],
    [/^:root, :root\[data-theme="light"\]$/, "light"],
    [/^:root\[data-theme="dark"\]$/, "dark"],
    [/^:root:not\(\[data-theme="light"\]\)$/, "system"],
  ];
  let palette = 0;
  for (const [, selector, body] of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const sel = selector.replace(/^[\s\S]*\{/, "").replace(/\/\*[\s\S]*?\*\//g, "").trim();
    const kind = SELECTORS.find(([re]) => re.test(sel))?.[1];
    const colours = [...body.matchAll(/(--[a-z0-9-]+):\s*(#[0-9a-fA-F]{3,8})\s*;/g)];
    if (!kind) {
      // Outside the palette, a colour is a variable, never a value.
      assert.doesNotMatch(body, /#[0-9a-fA-F]{3,8}\b/, `a colour outside the palette, in "${sel}"`);
      continue;
    }
    if (kind === "system") assert.match(css, /@media \(prefers-color-scheme: dark\) \{\s*:root:not\(\[data-theme="light"\]\)/);
    for (const [, name, value] of colours) rules[kind][name] = value.toLowerCase();
    palette += colours.length;
  }
  assert.ok(palette > 0, "no inline palette");
  return rules;
}

test("the inline palette of app-link.njk, redirect.njk, src/blog/index.njk and 404.njk equals the token file's values, colour for colour", async () => {
  const tokens = tokenValues(await readFile("design/web/tokens.css", "utf8"));
  await buildDocs("tests/fixtures/docs", async (read) => {
    for (const file of ["card/index.html", "node/index.html", "en/support/index.html", "fr/support/index.html", "blog/index.html", "404.html"]) {
      const palette = inlinePalette(await read(file));
      for (const [name, value] of Object.entries(palette.raw)) assert.equal(value, tokens.raw[name], `${file}: ${name}`);
      for (const theme of ["light", "dark"]) {
        assert.ok(Object.keys(palette[theme]).length >= 4, `${file}: a ${theme} palette`);
        for (const [name, value] of Object.entries(palette[theme]))
          assert.equal(value, tokens[theme][name] ?? `not a token of the ${theme} theme`, `${file} (${theme}): ${name}`);
      }
      assert.deepEqual(Object.keys(palette.dark).sort(), Object.keys(palette.light).sort(), `${file}: Paper and Ink name the same colours`);
      assert.deepEqual(palette.system, palette.dark, `${file}: the system's dark is Ink`);
    }
  });
});
